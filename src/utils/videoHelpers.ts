export type VideoSourceType = 'direct' | 'youtube' | 'drive';

export function isSafeVideoUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:video/')) {
    return trimmed.length <= 750_000;
  }
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
}

export function getYouTubeEmbedUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let videoId = '';

    if (host === 'youtu.be') {
      videoId = url.pathname.replace(/^\//, '').split('/')[0] || '';
    } else if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (url.pathname.startsWith('/watch')) {
        videoId = url.searchParams.get('v') || '';
      } else if (url.pathname.startsWith('/shorts/')) {
        videoId = url.pathname.split('/shorts/')[1]?.split('/')[0] || '';
      } else if (url.pathname.startsWith('/embed/')) {
        videoId = url.pathname.split('/embed/')[1]?.split('/')[0] || '';
      }
    }

    if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
    return `https://www.youtube.com/embed/${videoId}?rel=0`;
  } catch {
    return null;
  }
}

export function getGoogleDriveVideoEmbedUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 'drive.google.com') return null;

    const fileMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const id = fileMatch?.[1] || url.searchParams.get('id') || '';
    if (!id || !/^[a-zA-Z0-9_-]{10,80}$/.test(id)) return null;
    return `https://drive.google.com/file/d/${id}/preview`;
  } catch {
    return null;
  }
}

export function getVideoSourceType(raw?: string | null): VideoSourceType | null {
  if (!isSafeVideoUrl(raw)) return null;
  if (getYouTubeEmbedUrl(raw)) return 'youtube';
  if (getGoogleDriveVideoEmbedUrl(raw)) return 'drive';
  return 'direct';
}
