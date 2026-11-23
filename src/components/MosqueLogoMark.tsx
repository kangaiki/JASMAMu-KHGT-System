import { useEffect, useState } from 'react';

interface MosqueLogoMarkProps {
  logoUrl?: string;
  alt: string;
  accentColor?: string;
  className?: string;
}

const DEFAULT_LOGO_SRC = '/assets/aistudio/muhammadiyah_b1d7e086.png';

export function MosqueLogoMark({
  logoUrl,
  alt,
  className = 'w-12 h-12',
}: MosqueLogoMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  if (logoUrl === 'none') {
    return null;
  }

  const isCustomImage =
    Boolean(logoUrl) &&
    logoUrl !== 'builtin:emblem' &&
    (logoUrl!.startsWith('/uploads/') ||
      logoUrl!.startsWith('http://') ||
      logoUrl!.startsWith('https://') ||
      logoUrl!.startsWith('data:'));

  if (isCustomImage && !imgFailed) {
    return (
      <img
        src={logoUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${className} object-contain shrink-0`}
      />
    );
  }

  return (
    <img
      src={DEFAULT_LOGO_SRC}
      alt={alt || 'Logo Muhammadiyah'}
      className={`${className} object-contain shrink-0`}
    />
  );
}
