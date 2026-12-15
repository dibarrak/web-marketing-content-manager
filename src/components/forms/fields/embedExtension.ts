import { mergeAttributes, Node } from '@tiptap/core';

/**
 * Hosts allowed inside an embedded <iframe>. The editor schema drops any other
 * iframe, so pasting arbitrary HTML in "modo HTML" cannot inject foreign pages.
 */
const ALLOWED_HOSTS = [
  'www.youtube.com',
  'www.youtube-nocookie.com',
  'player.vimeo.com',
  'www.instagram.com',
  'www.tiktok.com',
];

const INSTAGRAM_PATH = /^\/(?:[\w.-]+\/)?(p|reel|reels|tv)\/([\w-]+)/;

/**
 * TikTok video URLs: `/@user/video/<id>`, `/embed/<id>`, `/embed/v2/<id>`,
 * `/player/v1/<id>` and the legacy mobile `/v/<id>.html`. Short links
 * (vm.tiktok.com, /t/…) are redirects that cannot be resolved here.
 */
const TIKTOK_PATH =
  /^\/(?:@[\w.-]+\/video|embed(?:\/v2)?|player\/v1|v)\/(\d+)(?:\.html)?\/?$/;

export function isTikTokEmbed(src: string): boolean {
  return src.startsWith('https://www.tiktok.com/player/v1/');
}

/** Returns a safe https src for the iframe, or null if the URL is not allowed. */
export function normalizeEmbedSrc(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;

  if (url.hostname === 'instagram.com' || url.hostname === 'www.instagram.com') {
    const m = INSTAGRAM_PATH.exec(url.pathname);
    if (!m) return null;
    const kind = m[1] === 'reels' ? 'reel' : m[1];
    return `https://www.instagram.com/${kind}/${m[2]}/embed`;
  }

  if (
    url.hostname === 'tiktok.com' ||
    url.hostname === 'www.tiktok.com' ||
    url.hostname === 'm.tiktok.com'
  ) {
    const m = TIKTOK_PATH.exec(url.pathname);
    return m ? `https://www.tiktok.com/player/v1/${m[1]}` : null;
  }

  if (url.hostname === 'youtu.be') {
    const id = url.pathname.slice(1);
    return /^[\w-]+$/.test(id) ? `https://www.youtube.com/embed/${id}` : null;
  }
  if (url.hostname === 'youtube.com' || url.hostname === 'www.youtube.com') {
    if (url.pathname === '/watch') {
      const id = url.searchParams.get('v');
      return id && /^[\w-]+$/.test(id) ? `https://www.youtube.com/embed/${id}` : null;
    }
  }

  if (url.hostname === 'vimeo.com') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}` : null;
  }

  // TikTok is fully handled above; never pass arbitrary tiktok.com pages through.
  if (url.hostname === 'www.tiktok.com') return null;

  return ALLOWED_HOSTS.includes(url.hostname) ? url.toString() : null;
}

/**
 * Block node that round-trips an <iframe> (YouTube, Vimeo, Instagram, TikTok).
 * It also converts a pasted Instagram `<blockquote class="instagram-media">` or
 * TikTok `<blockquote class="tiktok-embed">` snippet into the equivalent
 * iframe, since Webflow strips the <script> those snippets depend on.
 */
export const Embed = Node.create({
  name: 'embed',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: null },
      height: { default: null },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'iframe[src]',
        getAttrs: (el) => {
          const node = el as HTMLElement;
          const src = normalizeEmbedSrc(node.getAttribute('src') ?? '');
          if (!src) return false;
          return { src, height: node.getAttribute('height') };
        },
      },
      {
        tag: 'blockquote[data-instgrm-permalink]',
        priority: 100,
        getAttrs: (el) => {
          const src = normalizeEmbedSrc(
            (el as HTMLElement).getAttribute('data-instgrm-permalink') ?? '',
          );
          return src ? { src } : false;
        },
      },
      {
        tag: 'blockquote.tiktok-embed',
        priority: 100,
        getAttrs: (el) => {
          const node = el as HTMLElement;
          const id = node.getAttribute('data-video-id');
          const src = normalizeEmbedSrc(
            id && /^\d+$/.test(id)
              ? `https://www.tiktok.com/player/v1/${id}`
              : (node.getAttribute('cite') ?? ''),
          );
          return src ? { src } : false;
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const src = String(HTMLAttributes.src ?? '');
    const isInstagram = src.includes('instagram.com');
    const isTikTok = isTikTokEmbed(src);
    const [width, height] = isTikTok
      ? ['325', '580']
      : isInstagram
        ? ['400', '480']
        : ['560', '315'];
    return [
      'iframe',
      mergeAttributes(
        {
          src: HTMLAttributes.src,
          width,
          height: HTMLAttributes.height ?? height,
          frameborder: '0',
          loading: 'lazy',
          allowfullscreen: 'true',
          ...(isInstagram || isTikTok ? { scrolling: 'no' } : {}),
          ...(isTikTok ? { allow: 'encrypted-media; fullscreen; picture-in-picture' } : {}),
        },
        {},
      ),
    ];
  },

  addCommands() {
    return {
      setEmbed:
        (src: string) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { src } }),
    };
  },
});

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    embed: {
      setEmbed: (src: string) => ReturnType;
    };
  }
}
