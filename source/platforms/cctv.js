// ===============================
// CCTV Platform
// ===============================
// tv.cctv.com has no public, stable, unauthenticated HLS endpoint: the page's
// own player asks CNTV's VDN API for a signed CDN URL at play time. The only
// reliable way to reuse that is to embed the official live page, so this
// passive adapter mounts the page in an iframe and lets CCTV's player run.

class CCTVPlatform extends PassiveEmbedPlatform {
    static get name() {
        return 'cctv';
    }

    static get domains() {
        return [
            'tv.cctv.com',
            'cctv.com',
            '*.cctv.com'
        ];
    }

    // Only the live pages (/live/cctv1/, /live/cctv5plus/, ...) are streams.
    // Articles and topic pages share the domain and must stay normal URLs.
    static isUrl(url) {
        if (!url) return false;
        try {
            const parsed = new URL(url);
            if (!/(^|\.)cctv\.com$/i.test(parsed.hostname)) return false;
            return /^\/live\/[^/]+/i.test(parsed.pathname);
        } catch (e) {
            return false;
        }
    }

    static extractVideoId(url) {
        if (!url) return null;
        try {
            const parsed = new URL(url);
            const match = parsed.pathname.match(/^\/live\/([^/]+)/i);
            return match ? match[1].toLowerCase() : null;
        } catch (e) {
            return null;
        }
    }

    loadApi() {
        this.apiReady = true;
    }

    createPlayer(contentInfo, container, options = {}) {
        const videoId = typeof contentInfo === 'string' ? contentInfo : contentInfo.videoId;
        this.currentVideoId = videoId;

        const embedSrc = `https://tv.cctv.com/live/${encodeURIComponent(videoId)}/index.shtml`;
        const iframe = this.mountEmbedIframe(container, {
            src: embedSrc,
            id: 'cctv-iframe',
            allow: 'autoplay; fullscreen; encrypted-media',
            allowFullscreen: true,
            playsInline: true
        });
        if (!iframe) return null;

        this.applyEmbedNowPlaying({
            title: `CCTV: ${videoId}`,
            artist: 'CCTV',
            album: 'CCTV',
            url: this.getVideoUrl(videoId),
            documentTitle: 'CCTV Live - PWA Player'
        });

        if (options.onReady) options.onReady();

        return this.player;
    }

    getTitle() {
        return `CCTV: ${this.currentVideoId}`;
    }

    getVideoUrl(videoId) {
        const id = typeof videoId === 'object' ? videoId.videoId : videoId;
        return id ? `https://tv.cctv.com/live/${encodeURIComponent(id)}/index.shtml` : 'CCTV';
    }
}

registerPlatform(CCTVPlatform);

window.extractCCTVVideoId = CCTVPlatform.extractVideoId;
window.isCCTVUrl = (url) => CCTVPlatform.isUrl(url);
