/*
 * pwa-player WebAssembly core.
 *
 * Build:
 *   clang++ -O3 -s -flto=thin --config=$HOME/cfgs/wasm32-wasip1-noeh-nomtg.cfg \
 *           -fno-exceptions -fno-rtti -fno-unwind-tables \
 *           -fno-asynchronous-unwind-tables -fno-ident \
 *           -nostartfiles -Wl,--no-entry ... -o pwaplayer.wasm pwaplayer.cpp
 *   (see cpp/build.sh / cpp/CMakeLists.txt)
 *
 * Responsibilities:
 *   1. Parse the IPTV/radio catalogue JSON (iptvchannels.json) that is loaded
 *      on demand by JS and handed to the module. Names and URLs become sized
 *      ::fast_io::u8string_view slices of that buffer (or of a decode arena for
 *      escaped strings), so the catalogue costs no per-string allocation and
 *      no JS object graph / GC pressure.
 *   2. Filter + paginate + render the channel list DOM markup with fast_io, so
 *      the browser only has to innerHTML one string per page.
 *   3. Shuffle a permutation with ::std::shuffle over fast_io's white-hole
 *      entropy engine, used by the JavaScript queue randomiser.
 *
 * UI translations deliberately stay in JavaScript: a per-string wasm call costs
 * ~350 ns (UTF-8 encode + TextDecoder) against ~11 ns for a JS Map lookup, no
 * matter how fast the C++ side is. See build/bench_locale.js.
 *
 * Exported entry points are declared at the bottom of this file.
 */
#include <cstddef>
#include <cstdint>
#include <algorithm>

#include <fast_io.h>
#include <fast_io_dsal/array.h>
#include <fast_io_dsal/string.h>
#include <fast_io_dsal/string_view.h>
#include <fast_io_dsal/vector.h>

namespace
{

// One channel: sized name and optional zhcn name views, the URL range it owns
// in the flat url array, and its flags. The catalogue is parsed from JSON at
// runtime, so indices are 32 bit; nothing has to fit in a 16 bit constexpr
// table any more.
struct iptv_channel
{
	::fast_io::u8string_view name{};
	::fast_io::u8string_view zhcn{};
	::std::uint_least32_t url_first{};
	::std::uint_least32_t url_count{};
	::std::uint_least16_t flags{};
};

// Bit flags stored in iptv_channel::flags; mirrored in source/wasm.js.
inline constexpr ::std::uint_least16_t flag_nsfw{1};
inline constexpr ::std::uint_least16_t flag_cors{2};
inline constexpr ::std::uint_least16_t flag_radio{4};

// Language ids used by the renderer; anything unknown falls back to English.
enum class ui_language : ::std::uint_least32_t
{
	en,
	zhcn,
	ja
};

// Shared input buffer: JS writes the search string, or a single URL for
// pwa_url_flags(), into it before calling in.
inline constexpr ::std::size_t input_capacity{4096};
// Hard ceiling for one shuffle request; the buffer itself only grows to the size
// that is actually asked for, so the module does not reserve 256 KiB up front.
inline constexpr ::std::size_t shuffle_capacity{1u << 20};

inline ::fast_io::u8string out_str;
inline ::fast_io::u8string html_str;
inline ::fast_io::array<char8_t, input_capacity> input_buffer{};
inline ::fast_io::vector<::std::uint_least32_t> shuffle_buffer;
inline ::std::size_t shuffle_length{};
// One engine for the lifetime of the module, not one per shuffle_permutation()
// call: the engine buffers what it pulls from the OS, so a per-call engine
// throws that entropy away on every call and re-seeds from the same source
// every time. Keeping it global keeps the stream continuous.
inline ::fast_io::ibuf_white_hole_engine shuffle_engine;

// Catalogue storage. JS uploads iptvchannels.json into catalogue_json; parsed
// names/URLs are views into that buffer (or into string_arena when a string
// contained JSON escapes), so they stay valid until the next upload.
inline ::fast_io::u8string catalogue_json;
inline ::fast_io::u8string string_arena;
inline ::fast_io::vector<iptv_channel> channels;
inline ::fast_io::vector<::fast_io::u8string_view> channel_urls;
// 0 = last load succeeded, 1 = malformed JSON, 2 = valid JSON but no channels.
inline ::std::size_t catalogue_load_error{};

// Bits returned by pwa_url_flags(); mirrored in source/wasm.js.
inline constexpr ::std::uint_least32_t url_flag_ip_host{1};
inline constexpr ::std::uint_least32_t url_flag_plain_http{2};

// Case insensitive (ASCII) substring search over UTF-8 bytes. Multi-byte
// sequences are compared byte by byte, which is exact for non-ASCII input.
inline bool contains_ascii_ci(::fast_io::u8string_view hay, ::fast_io::u8string_view needle) noexcept
{
	if (needle.is_empty())
	{
		return true;
	}
	if (hay.size() < needle.size())
	{
		return false;
	}
	auto const n{needle.size()};
	for (::std::size_t i{}; i + n <= hay.size(); ++i)
	{
		::std::size_t j{};
		while (j != n && ::fast_io::char_category::to_c_lower(hay[i + j]) ==
					::fast_io::char_category::to_c_lower(needle[j]))
		{
			++j;
		}
		if (j == n)
		{
			return true;
		}
	}
	return false;
}

inline bool starts_with(::fast_io::u8string_view hay, ::fast_io::u8string_view prefix) noexcept
{
	if (hay.size() < prefix.size())
	{
		return false;
	}
	for (::std::size_t i{}; i != prefix.size(); ++i)
	{
		if (::fast_io::char_category::to_c_lower(hay[i]) != ::fast_io::char_category::to_c_lower(prefix[i]))
		{
			return false;
		}
	}
	return true;
}

inline ::fast_io::u8string_view display_name(iptv_channel const &ch, ui_language lang) noexcept
{
	if (lang == ui_language::zhcn && !ch.zhcn.is_empty())
	{
		return ch.zhcn;
	}
	return ch.name;
}

inline ::fast_io::u8string_view channel_url(iptv_channel const &ch, ::std::size_t index) noexcept
{
	return channel_urls[ch.url_first + index];
}

/* ---- catalogue JSON parser ----------------------------------------
 *
 * The document is generated by build/gen_iptv_json.js, so the shape is fixed:
 *
 *   {"version":1,"channels":[
 *     {"name":"...","urls":["..."],"nsfw":true,"cors":true,"radio":true,
 *      "zhcn":"..."},
 *     ...
 *   ]}
 *
 * Strings without escapes stay views into catalogue_json; only a string that
 * contains a backslash is copied into string_arena. The arena is reserved up
 * front to the whole document size, and a decoded string is never longer than
 * its escaped form, so views into it stay valid for the whole parse.
 */

struct json_cursor
{
	::fast_io::u8string_view src{};
	::std::size_t pos{};
};

inline void json_skip_ws(json_cursor &cur) noexcept
{
	while (cur.pos < cur.src.size())
	{
		char8_t const ch{cur.src[cur.pos]};
		if (ch != u8' ' && ch != u8'\t' && ch != u8'\n' && ch != u8'\r')
		{
			break;
		}
		++cur.pos;
	}
}

inline char8_t json_peek(json_cursor &cur) noexcept
{
	json_skip_ws(cur);
	return cur.pos < cur.src.size() ? cur.src[cur.pos] : char8_t{};
}

inline bool json_expect(json_cursor &cur, char8_t expected) noexcept
{
	if (json_peek(cur) != expected)
	{
		return false;
	}
	++cur.pos;
	return true;
}

inline bool json_try_literal(json_cursor &cur, ::fast_io::u8string_view literal) noexcept
{
	json_skip_ws(cur);
	if (cur.pos + literal.size() > cur.src.size())
	{
		return false;
	}
	for (::std::size_t i{}; i != literal.size(); ++i)
	{
		if (cur.src[cur.pos + i] != literal[i])
		{
			return false;
		}
	}
	cur.pos += literal.size();
	return true;
}

inline bool json_parse_hex4(::fast_io::u8string_view src, ::std::size_t pos, ::std::uint_least32_t &value) noexcept
{
	value = 0;
	if (pos + 4u > src.size())
	{
		return false;
	}
	for (::std::size_t i{}; i != 4u; ++i)
	{
		char8_t const ch{src[pos + i]};
		::std::uint_least32_t digit{};
		if (ch >= u8'0' && ch <= u8'9')
		{
			digit = static_cast<::std::uint_least32_t>(ch - u8'0');
		}
		else if (ch >= u8'a' && ch <= u8'f')
		{
			digit = static_cast<::std::uint_least32_t>(ch - u8'a' + 10);
		}
		else if (ch >= u8'A' && ch <= u8'F')
		{
			digit = static_cast<::std::uint_least32_t>(ch - u8'A' + 10);
		}
		else
		{
			return false;
		}
		value = value * 16u + digit;
	}
	return true;
}

inline void arena_push_utf8(::std::uint_least32_t cp)
{
	if (cp < 0x80u)
	{
		string_arena.push_back(static_cast<char8_t>(cp));
	}
	else if (cp < 0x800u)
	{
		string_arena.push_back(static_cast<char8_t>(0xC0u | (cp >> 6)));
		string_arena.push_back(static_cast<char8_t>(0x80u | (cp & 0x3Fu)));
	}
	else if (cp < 0x10000u)
	{
		string_arena.push_back(static_cast<char8_t>(0xE0u | (cp >> 12)));
		string_arena.push_back(static_cast<char8_t>(0x80u | ((cp >> 6) & 0x3Fu)));
		string_arena.push_back(static_cast<char8_t>(0x80u | (cp & 0x3Fu)));
	}
	else
	{
		string_arena.push_back(static_cast<char8_t>(0xF0u | (cp >> 18)));
		string_arena.push_back(static_cast<char8_t>(0x80u | ((cp >> 12) & 0x3Fu)));
		string_arena.push_back(static_cast<char8_t>(0x80u | ((cp >> 6) & 0x3Fu)));
		string_arena.push_back(static_cast<char8_t>(0x80u | (cp & 0x3Fu)));
	}
}

inline bool json_parse_string(json_cursor &cur, ::fast_io::u8string_view &out) noexcept
{
	if (!json_expect(cur, u8'"'))
	{
		return false;
	}
	::std::size_t const begin{cur.pos};
	::std::size_t end{begin};
	bool escaped{};
	while (end < cur.src.size())
	{
		char8_t const ch{cur.src[end]};
		if (ch == u8'"')
		{
			break;
		}
		if (ch == u8'\\')
		{
			escaped = true;
			++end;
			if (end >= cur.src.size())
			{
				return false;
			}
		}
		else if (ch < 0x20)
		{
			return false;
		}
		++end;
	}
	if (end >= cur.src.size())
	{
		return false;
	}

	if (!escaped)
	{
		out = ::fast_io::u8string_view{cur.src.data() + begin, end - begin};
		cur.pos = end + 1u;
		return true;
	}

	::std::size_t const arena_begin{string_arena.size()};
	for (::std::size_t i{begin}; i != end; ++i)
	{
		char8_t const ch{cur.src[i]};
		if (ch != u8'\\')
		{
			string_arena.push_back(ch);
			continue;
		}
		++i;
		if (i >= end)
		{
			return false;
		}
		switch (cur.src[i])
		{
		case u8'"': string_arena.push_back(u8'"'); break;
		case u8'\\': string_arena.push_back(u8'\\'); break;
		case u8'/': string_arena.push_back(u8'/'); break;
		case u8'b': string_arena.push_back(0x08); break;
		case u8'f': string_arena.push_back(0x0C); break;
		case u8'n': string_arena.push_back(u8'\n'); break;
		case u8'r': string_arena.push_back(u8'\r'); break;
		case u8't': string_arena.push_back(u8'\t'); break;
		case u8'u':
		{
			::std::uint_least32_t cp{};
			if (!json_parse_hex4(cur.src, i + 1u, cp))
			{
				return false;
			}
			i += 4u;
			arena_push_utf8(cp);
			break;
		}
		default:
			return false;
		}
	}
	out = ::fast_io::u8string_view{string_arena.data() + arena_begin, string_arena.size() - arena_begin};
	cur.pos = end + 1u;
	return true;
}

inline bool json_parse_bool(json_cursor &cur, bool &out) noexcept
{
	if (json_try_literal(cur, ::fast_io::u8string_view{u8"true"}))
	{
		out = true;
		return true;
	}
	if (json_try_literal(cur, ::fast_io::u8string_view{u8"false"}))
	{
		out = false;
		return true;
	}
	return false;
}

inline bool json_parse_uint(json_cursor &cur, ::std::uint_least32_t &out) noexcept
{
	json_skip_ws(cur);
	if (cur.pos >= cur.src.size() || cur.src[cur.pos] < u8'0' || cur.src[cur.pos] > u8'9')
	{
		return false;
	}
	::std::uint_least32_t value{};
	while (cur.pos < cur.src.size() && cur.src[cur.pos] >= u8'0' && cur.src[cur.pos] <= u8'9')
	{
		value = value * 10u + static_cast<::std::uint_least32_t>(cur.src[cur.pos] - u8'0');
		++cur.pos;
	}
	out = value;
	return true;
}

inline bool json_skip_value(json_cursor &cur, ::std::size_t depth) noexcept
{
	if (depth > 16u)
	{
		return false;
	}
	char8_t const ch{json_peek(cur)};
	if (ch == char8_t{})
	{
		return false;
	}
	if (ch == u8'"')
	{
		::fast_io::u8string_view ignored;
		return json_parse_string(cur, ignored);
	}
	if (ch == u8'{' || ch == u8'[')
	{
		char8_t const close{ch == u8'{' ? u8'}' : u8']'};
		++cur.pos;
		if (json_peek(cur) == close)
		{
			++cur.pos;
			return true;
		}
		for (;;)
		{
			if (ch == u8'{')
			{
				::fast_io::u8string_view key;
				if (!json_parse_string(cur, key) || !json_expect(cur, u8':'))
				{
					return false;
				}
			}
			if (!json_skip_value(cur, depth + 1u))
			{
				return false;
			}
			char8_t const next{json_peek(cur)};
			if (next == u8',')
			{
				++cur.pos;
				continue;
			}
			if (next == close)
			{
				++cur.pos;
				return true;
			}
			return false;
		}
	}
	if (json_try_literal(cur, ::fast_io::u8string_view{u8"true"}) ||
	    json_try_literal(cur, ::fast_io::u8string_view{u8"false"}) ||
	    json_try_literal(cur, ::fast_io::u8string_view{u8"null"}))
	{
		return true;
	}
	json_skip_ws(cur);
	if (cur.pos >= cur.src.size())
	{
		return false;
	}
	bool saw_digit{};
	if (cur.src[cur.pos] == u8'-')
	{
		++cur.pos;
	}
	while (cur.pos < cur.src.size() && cur.src[cur.pos] >= u8'0' && cur.src[cur.pos] <= u8'9')
	{
		saw_digit = true;
		++cur.pos;
	}
	if (!saw_digit)
	{
		return false;
	}
	if (cur.pos < cur.src.size() && cur.src[cur.pos] == u8'.')
	{
		++cur.pos;
		while (cur.pos < cur.src.size() && cur.src[cur.pos] >= u8'0' && cur.src[cur.pos] <= u8'9')
		{
			++cur.pos;
		}
	}
	if (cur.pos < cur.src.size() && (cur.src[cur.pos] == u8'e' || cur.src[cur.pos] == u8'E'))
	{
		++cur.pos;
		if (cur.pos < cur.src.size() && (cur.src[cur.pos] == u8'+' || cur.src[cur.pos] == u8'-'))
		{
			++cur.pos;
		}
		while (cur.pos < cur.src.size() && cur.src[cur.pos] >= u8'0' && cur.src[cur.pos] <= u8'9')
		{
			++cur.pos;
		}
	}
	return true;
}

inline bool json_parse_urls(json_cursor &cur, iptv_channel &ch) noexcept
{
	if (!json_expect(cur, u8'['))
	{
		return false;
	}
	if (json_peek(cur) == u8']')
	{
		return false;
	}
	for (;;)
	{
		::fast_io::u8string_view url;
		if (!json_parse_string(cur, url) || url.is_empty())
		{
			return false;
		}
		channel_urls.push_back(url);
		++ch.url_count;
		char8_t const next{json_peek(cur)};
		if (next == u8',')
		{
			++cur.pos;
			continue;
		}
		if (next == u8']')
		{
			++cur.pos;
			return true;
		}
		return false;
	}
}

inline bool json_parse_channel(json_cursor &cur) noexcept
{
	if (!json_expect(cur, u8'{'))
	{
		return false;
	}
	iptv_channel ch{};
	ch.url_first = static_cast<::std::uint_least32_t>(channel_urls.size());
	bool has_name{};
	if (json_peek(cur) == u8'}')
	{
		return false;
	}
	for (;;)
	{
		::fast_io::u8string_view key;
		if (!json_parse_string(cur, key) || !json_expect(cur, u8':'))
		{
			return false;
		}
		if (key == ::fast_io::u8string_view{u8"name"})
		{
			if (!json_parse_string(cur, ch.name) || ch.name.is_empty())
			{
				return false;
			}
			has_name = true;
		}
		else if (key == ::fast_io::u8string_view{u8"zhcn"})
		{
			if (!json_parse_string(cur, ch.zhcn))
			{
				return false;
			}
		}
		else if (key == ::fast_io::u8string_view{u8"urls"})
		{
			if (!json_parse_urls(cur, ch))
			{
				return false;
			}
		}
		else if (key == ::fast_io::u8string_view{u8"nsfw"})
		{
			bool value{};
			if (!json_parse_bool(cur, value))
			{
				return false;
			}
			if (value)
			{
				ch.flags |= flag_nsfw;
			}
		}
		else if (key == ::fast_io::u8string_view{u8"cors"})
		{
			bool value{};
			if (!json_parse_bool(cur, value))
			{
				return false;
			}
			if (value)
			{
				ch.flags |= flag_cors;
			}
		}
		else if (key == ::fast_io::u8string_view{u8"radio"})
		{
			bool value{};
			if (!json_parse_bool(cur, value))
			{
				return false;
			}
			if (value)
			{
				ch.flags |= flag_radio;
			}
		}
		else if (!json_skip_value(cur, 1u))
		{
			return false;
		}

		char8_t const next{json_peek(cur)};
		if (next == u8',')
		{
			++cur.pos;
			continue;
		}
		if (next == u8'}')
		{
			++cur.pos;
			break;
		}
		return false;
	}
	if (!has_name || ch.url_count == 0)
	{
		return false;
	}
	channels.push_back(ch);
	return true;
}

inline bool json_parse_channels(json_cursor &cur) noexcept
{
	if (!json_expect(cur, u8'['))
	{
		return false;
	}
	if (json_peek(cur) == u8']')
	{
		return false;
	}
	for (;;)
	{
		if (!json_parse_channel(cur))
		{
			return false;
		}
		char8_t const next{json_peek(cur)};
		if (next == u8',')
		{
			++cur.pos;
			continue;
		}
		if (next == u8']')
		{
			++cur.pos;
			return true;
		}
		return false;
	}
}

inline bool json_parse_catalogue(::fast_io::u8string_view src) noexcept
{
	channels.clear();
	channel_urls.clear();
	string_arena.clear();
	string_arena.reserve(src.size());

	json_cursor cur{src};
	if (!json_expect(cur, u8'{'))
	{
		return false;
	}
	if (json_peek(cur) == u8'}')
	{
		return false;
	}
	bool have_channels{};
	for (;;)
	{
		::fast_io::u8string_view key;
		if (!json_parse_string(cur, key) || !json_expect(cur, u8':'))
		{
			return false;
		}
		if (key == ::fast_io::u8string_view{u8"version"})
		{
			::std::uint_least32_t version{};
			if (!json_parse_uint(cur, version) || version != 1u)
			{
				return false;
			}
		}
		else if (key == ::fast_io::u8string_view{u8"channels"})
		{
			if (have_channels || !json_parse_channels(cur))
			{
				return false;
			}
			have_channels = true;
		}
		else if (!json_skip_value(cur, 0u))
		{
			return false;
		}

		char8_t const next{json_peek(cur)};
		if (next == u8',')
		{
			++cur.pos;
			continue;
		}
		if (next == u8'}')
		{
			++cur.pos;
			break;
		}
		return false;
	}
	json_skip_ws(cur);
	return have_channels && !channels.is_empty() && cur.pos == src.size();
}

// Host part of a URL, i.e. what is between the "://" separator and the first /?#.
inline ::fast_io::u8string_view url_host(::fast_io::u8string_view url) noexcept
{
	::std::size_t separator{url.size()};
	for (::std::size_t i{}; i + 3u <= url.size(); ++i)
	{
		if (url[i] == u8':' && url[i + 1u] == u8'/' && url[i + 2u] == u8'/')
		{
			separator = i;
			break;
		}
	}
	if (separator == url.size())
	{
		return {};
	}
	::std::size_t begin{separator + 3u};
	::std::size_t end{begin};
	while (end != url.size() && url[end] != u8'/' && url[end] != u8'?' && url[end] != u8'#')
	{
		++end;
	}
	// Drop a userinfo component, if any ("user:pass@host").
	for (::std::size_t i{begin}; i != end; ++i)
	{
		if (url[i] == u8'@')
		{
			begin = i + 1u;
		}
	}
	return ::fast_io::u8string_view{url.data() + begin, end - begin};
}

inline bool is_ip_address_url(::fast_io::u8string_view url) noexcept
{
	auto host{url_host(url)};
	if (host.is_empty())
	{
		return false;
	}
	// Bracketed IPv6 literal, e.g. [fe80::1]:8080
	if (host.front() == u8'[')
	{
		::std::size_t i{1};
		for (; i != host.size() && host[i] != u8']'; ++i)
		{
			if (!::fast_io::char_category::is_c_xdigit(host[i]) && host[i] != u8':')
			{
				return false;
			}
		}
		return i != 1;
	}
	// Bare IPv6 (rare, but accepted by the JS implementation as well)
	bool has_colon{};
	bool all_hex{true};
	for (char8_t ch : host)
	{
		if (ch == u8':')
		{
			has_colon = true;
		}
		else if (!::fast_io::char_category::is_c_xdigit(ch))
		{
			all_hex = false;
			break;
		}
	}
	if (has_colon && all_hex)
	{
		return true;
	}
	// Dotted quad, ignoring a trailing ":port"
	::std::size_t end{host.size()};
	for (::std::size_t i{}; i != host.size(); ++i)
	{
		if (host[i] == u8':')
		{
			end = i;
			break;
		}
	}
	::std::size_t group{};
	::std::size_t digits{};
	for (::std::size_t i{}; i != end; ++i)
	{
		char8_t const ch{host[i]};
		if (ch == u8'.')
		{
			if (digits == 0 || digits > 3)
			{
				return false;
			}
			++group;
			digits = 0;
			continue;
		}
		if (!::fast_io::char_category::is_c_digit(ch))
		{
			return false;
		}
		++digits;
	}
	return group == 3 && digits != 0 && digits <= 3;
}

inline bool is_plain_http_url(::fast_io::u8string_view url) noexcept
{
	return starts_with(url, ::fast_io::u8string_view{u8"http://"});
}

// Escape a name/URL for safe inclusion in text nodes and attributes.
inline void print_escaped(::fast_io::u8ostring_ref_fast_io out, ::fast_io::u8string_view sv)
{
	using namespace ::fast_io::io;
	::std::size_t run_begin{};
	for (::std::size_t i{}; i != sv.size(); ++i)
	{
		char8_t const ch{sv[i]};
		::fast_io::u8string_view replacement{};
		switch (ch)
		{
		case u8'&': replacement = ::fast_io::u8string_view{u8"&amp;"}; break;
		case u8'<': replacement = ::fast_io::u8string_view{u8"&lt;"}; break;
		case u8'>': replacement = ::fast_io::u8string_view{u8"&gt;"}; break;
		case u8'"': replacement = ::fast_io::u8string_view{u8"&quot;"}; break;
		case u8'\'': replacement = ::fast_io::u8string_view{u8"&#39;"}; break;
		default: continue;
		}
		if (i != run_begin)
		{
			print(out, ::fast_io::u8string_view{sv.data() + run_begin, i - run_begin});
		}
		print(out, replacement);
		run_begin = i + 1u;
	}
	if (run_begin != sv.size())
	{
		print(out, ::fast_io::u8string_view{sv.data() + run_begin, sv.size() - run_begin});
	}
}

inline void print_url_badge(::fast_io::u8ostring_ref_fast_io out, ::fast_io::u8string_view url)
{
	using namespace ::fast_io::io;
	if (is_ip_address_url(url))
	{
		print(out, u8"<span class=\"iptv-badge iptv-ip-badge\" title=\"IP address - may need CORS bypass server\">IP</span>");
	}
	else if (is_plain_http_url(url))
	{
		print(out, u8"<span class=\"iptv-badge iptv-http-badge\" title=\"HTTP - may require CORS bypass\">HTTP</span>");
	}
}

inline void render_channel(::fast_io::u8ostring_ref_fast_io out, ::std::size_t index, iptv_channel const &ch,
			   bool nsfw_unlocked, ui_language lang)
{
	using namespace ::fast_io::io;
	auto const name{display_name(ch, lang)};
	auto const primary_url{channel_url(ch, 0)};

	print(out, u8"<li class=\"iptv-node\" data-ch=\"", index, u8"\"><div class=\"iptv-header\">");
	if (ch.url_count > 1)
	{
		print(out, u8"<button class=\"iptv-toggle\"><span class=\"iptv-toggle-text\" data-icon=\"chevronRight\"></span>"
			   u8"<span class=\"iptv-count-badge\">(",
		      ch.url_count, u8")</span></button>");
	}
	else
	{
		print(out, u8"<button class=\"iptv-toggle\" data-icon=\"chevronRight\"></button>");
	}
	print(out, u8"<span class=\"iptv-name\">");
	print_escaped(out, name);
	if ((ch.flags & flag_nsfw) && nsfw_unlocked)
	{
		print(out, u8"<span class=\"iptv-badge iptv-nsfw-badge\">NSFW</span>");
	}
	if (ch.flags & flag_radio)
	{
		print(out, u8"<span class=\"iptv-badge iptv-radio-badge\">RADIO</span>");
	}
	if (ch.flags & flag_cors)
	{
		print(out, u8"<span class=\"iptv-badge iptv-http-badge\" title=\"Always uses CORS bypass\">CORS</span>");
	}
	else
	{
		print_url_badge(out, primary_url);
	}
	print(out, u8"</span><button class=\"iptv-menu\" data-icon=\"ellipsisV\" title=\"Menu\"></button></div>"
		   u8"<ul class=\"iptv-sub hidden\">");
	for (::std::size_t i{}; i != ch.url_count; ++i)
	{
		auto const url{channel_url(ch, i)};
		print(out, u8"<li class=\"iptv-subitem\" data-ch=\"", index, u8"\" data-url=\"", i,
		      u8"\"><span class=\"iptv-url-text\">");
		print_escaped(out, url);
		print_url_badge(out, url);
		print(out, u8"</span><button class=\"iptv-sub-menu\" data-icon=\"ellipsisV\" title=\"Menu\"></button></li>");
	}
	print(out, u8"</ul></li>");
}

enum class channel_kind : ::std::uint_least32_t
{
	all,
	tv,
	radio
};

struct iptv_query
{
	::fast_io::u8string_view search{};
	bool nsfw_unlocked{};
	ui_language lang{};
	channel_kind kind{channel_kind::all};
};

inline bool channel_matches(iptv_channel const &ch, iptv_query const &q) noexcept
{
	if ((ch.flags & flag_nsfw) && !q.nsfw_unlocked)
	{
		return false;
	}
	bool const is_radio{(ch.flags & flag_radio) != 0};
	if (q.kind == channel_kind::tv && is_radio)
	{
		return false;
	}
	if (q.kind == channel_kind::radio && !is_radio)
	{
		return false;
	}
	if (q.search.is_empty())
	{
		return true;
	}
	if (contains_ascii_ci(ch.name, q.search))
	{
		return true;
	}
	if (!ch.zhcn.is_empty() && contains_ascii_ci(ch.zhcn, q.search))
	{
		return true;
	}
	return false;
}

inline ::std::size_t filtered_channel_count(iptv_query const &q) noexcept
{
	::std::size_t count{};
	for (iptv_channel const &ch : channels)
	{
		if (channel_matches(ch, q))
		{
			++count;
		}
	}
	return count;
}

// Render the `count` channels starting at filtered ordinal `start`.
inline ::std::size_t render_channel_page(iptv_query const &q, ::std::size_t start, ::std::size_t count)
{
	using namespace ::fast_io::io;
	html_str.clear();
	if (count == 0)
	{
		return 0;
	}
	::fast_io::u8ostring_ref_fast_io out{::std::addressof(html_str)};
	::std::size_t ordinal{};
	::std::size_t rendered{};
	for (::std::size_t index{}; index != channels.size(); ++index)
	{
		iptv_channel const &ch{channels[index]};
		if (!channel_matches(ch, q))
		{
			continue;
		}
		if (ordinal >= start)
		{
			render_channel(out, index, ch, q.nsfw_unlocked, q.lang);
			if (++rendered == count)
			{
				break;
			}
		}
		++ordinal;
	}
	return rendered;
}

inline void write_out(::fast_io::u8string_view sv)
{
	out_str.clear();
	::fast_io::u8ostring_ref_fast_io out{::std::addressof(out_str)};
	::fast_io::io::print(out, sv);
}

} // namespace

extern "C"
{
	/* ---- IPTV catalogue ------------------------------------------------ */

	// JS uploads iptvchannels.json here: grow the module buffer to `capacity`
	// bytes, return its pointer, copy the file in, then call
	// iptv_load_catalogue() with the number of bytes actually written.
	[[__gnu__::__visibility__("default")]] char8_t *pwa_catalogue_ptr(::std::size_t capacity)
	{
		catalogue_json.resize(capacity);
		return catalogue_json.data();
	}

	// Parse the uploaded JSON. Returns the number of channels, or 0 on error;
	// iptv_load_error() then reports 1 (malformed) or 2 (empty catalogue).
	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_load_catalogue(::std::size_t length) noexcept
	{
		catalogue_load_error = 0;
		if (length == 0 || length > catalogue_json.size() ||
		    !json_parse_catalogue(::fast_io::u8string_view{catalogue_json.data(), length}))
		{
			channels.clear();
			channel_urls.clear();
			catalogue_load_error = 1;
			return 0;
		}
		if (channels.is_empty())
		{
			catalogue_load_error = 2;
			return 0;
		}
		return channels.size();
	}

	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_load_error() noexcept
	{
		return catalogue_load_error;
	}

	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_channel_count() noexcept
	{
		return channels.size();
	}

	// Writes the display name of channel `index` (language aware) into the
	// shared output buffer and returns its length; 0 for an invalid index.
	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_channel_name(::std::size_t index,
									      ::std::uint_least32_t lang) noexcept
	{
		if (index >= channels.size())
		{
			return 0;
		}
		write_out(display_name(channels[index], static_cast<ui_language>(lang)));
		return out_str.size();
	}

	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_channel_url_count(::std::size_t index) noexcept
	{
		if (index >= channels.size())
		{
			return 0;
		}
		return channels[index].url_count;
	}

	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_channel_url(::std::size_t index,
									     ::std::size_t url_index) noexcept
	{
		if (index >= channels.size())
		{
			return 0;
		}
		iptv_channel const &ch{channels[index]};
		if (url_index >= ch.url_count)
		{
			return 0;
		}
		write_out(channel_url(ch, url_index));
		return out_str.size();
	}

	[[__gnu__::__visibility__("default")]] ::std::uint_least32_t iptv_channel_flags(::std::size_t index) noexcept
	{
		if (index >= channels.size())
		{
			return 0;
		}
		return channels[index].flags;
	}

	/* ---- filtering + paging + DOM rendering ---------------------------- */

	[[__gnu__::__visibility__("default")]] char8_t *pwa_input_ptr() noexcept
	{
		return input_buffer.data();
	}

	[[__gnu__::__visibility__("default")]] ::std::size_t pwa_input_capacity() noexcept
	{
		return input_capacity;
	}

	// Classify a single URL so JS and C++ agree on the badges/behaviour for
	// built-in and custom channels. Bit 0: IP literal host, bit 1: plain HTTP.
	[[__gnu__::__visibility__("default")]] ::std::uint_least32_t pwa_url_flags(::std::uint8_t const *url,
										  ::std::size_t url_len) noexcept
	{
		::fast_io::u8string_view const sv{reinterpret_cast<char8_t const *>(url), url_len};
		::std::uint_least32_t flags{};
		if (is_ip_address_url(sv))
		{
			flags |= url_flag_ip_host;
		}
		if (is_plain_http_url(sv))
		{
			flags |= url_flag_plain_http;
		}
		return flags;
	}

	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_filtered_count(::std::uint8_t const *search,
										::std::size_t search_len,
										::std::uint_least32_t nsfw_unlocked,
										::std::uint_least32_t kind) noexcept
	{
		iptv_query const q{::fast_io::u8string_view{reinterpret_cast<char8_t const *>(search), search_len},
				   nsfw_unlocked != 0, ui_language::en, static_cast<channel_kind>(kind)};
		return filtered_channel_count(q);
	}

	// Renders filtered ordinals [start, start + count) as <li> markup into the
	// HTML buffer and returns how many channels were written.
	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_render_page(::std::uint8_t const *search,
									     ::std::size_t search_len,
									     ::std::size_t start,
									     ::std::size_t count,
									     ::std::uint_least32_t nsfw_unlocked,
									     ::std::uint_least32_t lang,
									     ::std::uint_least32_t kind) noexcept
	{
		iptv_query const q{::fast_io::u8string_view{reinterpret_cast<char8_t const *>(search), search_len},
				   nsfw_unlocked != 0, static_cast<ui_language>(lang),
				   static_cast<channel_kind>(kind)};
		return render_channel_page(q, start, count);
	}

	[[__gnu__::__visibility__("default")]] char8_t const *iptv_html_ptr() noexcept
	{
		return html_str.c_str();
	}

	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_html_len() noexcept
	{
		return html_str.size();
	}

	[[__gnu__::__visibility__("default")]] char8_t const *iptv_out_ptr() noexcept
	{
		return out_str.c_str();
	}

	[[__gnu__::__visibility__("default")]] ::std::size_t iptv_out_len() noexcept
	{
		return out_str.size();
	}

	/* ---- shuffle ------------------------------------------------------- */

	// Fills 0..n-1 and shuffles it with ::std::shuffle, driven by fast_io's
	// white hole (getrandom) entropy engine. Returns the permutation length.
	[[__gnu__::__visibility__("default")]] ::std::size_t shuffle_permutation(::std::size_t n) noexcept
	{
		if (n > shuffle_capacity)
		{
			n = shuffle_capacity;
		}
		shuffle_length = n;
		if (n == 0)
		{
			return 0;
		}
		shuffle_buffer.resize(n);
		for (::std::size_t i{}; i != n; ++i)
		{
			shuffle_buffer[i] = static_cast<::std::uint_least32_t>(i);
		}
		::std::shuffle(shuffle_buffer.data(), shuffle_buffer.data() + n, shuffle_engine);
		return shuffle_length;
	}

	[[__gnu__::__visibility__("default")]] ::std::uint_least32_t *shuffle_permutation_ptr() noexcept
	{
		return shuffle_buffer.data();
	}

	[[__gnu__::__visibility__("default")]] ::std::size_t shuffle_permutation_len() noexcept
	{
		return shuffle_length;
	}

}
