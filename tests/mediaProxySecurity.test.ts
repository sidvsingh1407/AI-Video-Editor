import { describe, expect, it } from 'vitest';
import { validateProxyUrl } from '../server/mediaProxy';

describe('Media Proxy SSRF Guard', () => {
  it('blocks AWS metadata IP and localhost', () => {
    expect(validateProxyUrl('http://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(validateProxyUrl('https://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(validateProxyUrl('https://localhost:3000/api/health').ok).toBe(false);
    expect(validateProxyUrl('https://127.0.0.1/secret').ok).toBe(false);
  });

  it('blocks non-HTTPS and unallowlisted domains', () => {
    expect(validateProxyUrl('http://cdn.coverr.co/videos/test.mp4').ok).toBe(false);
    expect(validateProxyUrl('https://evil.example.com/payload.mp4').ok).toBe(false);
    expect(validateProxyUrl('https://user:pass@cdn.coverr.co/test.mp4').ok).toBe(false);
  });

  it('allows allowlisted HTTPS stock media hosts', () => {
    expect(validateProxyUrl('https://cdn.coverr.co/videos/coverr-typing-123/1080p.mp4').ok).toBe(true);
    expect(validateProxyUrl('https://images-assets.nasa.gov/image/PIA12345/PIA12345~orig.jpg').ok).toBe(true);
    expect(validateProxyUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg').ok).toBe(true);
    expect(validateProxyUrl('https://live.staticflickr.com/65535/12345_abc_b.jpg').ok).toBe(true);
  });
});
