import { describe, expect, it } from 'vitest';
import { isTikTokEmbed, normalizeEmbedSrc } from './embedExtension';

const PLAYER = 'https://www.tiktok.com/player/v1/7234567890123456789';

describe('normalizeEmbedSrc – TikTok', () => {
  it.each([
    'https://www.tiktok.com/@kueski/video/7234567890123456789',
    'https://www.tiktok.com/@kueski.mx/video/7234567890123456789?is_from_webapp=1&sender_device=pc',
    'https://tiktok.com/@kueski/video/7234567890123456789/',
    'https://m.tiktok.com/v/7234567890123456789.html',
    'https://www.tiktok.com/embed/7234567890123456789',
    'https://www.tiktok.com/embed/v2/7234567890123456789',
    PLAYER,
    `${PLAYER}?autoplay=1`,
  ])('normalizes %s to the player iframe', (raw) => {
    expect(normalizeEmbedSrc(raw)).toBe(PLAYER);
  });

  it.each([
    'http://www.tiktok.com/@kueski/video/7234567890123456789',
    'https://vm.tiktok.com/ZMabc123/',
    'https://www.tiktok.com/t/ZMabc123/',
    'https://www.tiktok.com/@kueski',
    'https://www.tiktok.com/@kueski/photo/7234567890123456789',
    'https://www.tiktok.com/login',
    'https://evil.tiktok.com.attacker.io/@a/video/1',
  ])('rejects %s', (raw) => {
    expect(normalizeEmbedSrc(raw)).toBeNull();
  });

  it('detects TikTok player srcs', () => {
    expect(isTikTokEmbed(PLAYER)).toBe(true);
    expect(isTikTokEmbed('https://www.youtube.com/embed/abc')).toBe(false);
  });

  it('keeps existing providers working', () => {
    expect(normalizeEmbedSrc('https://youtu.be/abc_123')).toBe('https://www.youtube.com/embed/abc_123');
    expect(normalizeEmbedSrc('https://www.instagram.com/reel/Cx1/')).toBe(
      'https://www.instagram.com/reel/Cx1/embed',
    );
  });
});
