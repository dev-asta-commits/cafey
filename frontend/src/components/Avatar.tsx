import { useState, type CSSProperties } from 'react';
import { avatarColor, initials } from '../lib/format';

/**
 * User avatar: shows the uploaded image when present, otherwise falls back to
 * the deterministic coloured initials tile.
 */
export function Avatar({
  name,
  image,
  size = 36,
  className = '',
}: {
  name: string;
  image?: string | null;
  size?: number;
  className?: string;
}) {
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const showImage = Boolean(image) && brokenSrc !== image;

  if (showImage) {
    return (
      <img
        src={image!}
        alt={name}
        width={size}
        height={size}
        draggable={false}
        onError={() => setBrokenSrc(image ?? null)}
        className={`avatar shrink-0 object-cover ${className}`}
        style={{ '--avatar-size': `${size}px` } as CSSProperties}
      />
    );
  }

  return (
    <span
      className={`avatar grid shrink-0 place-items-center font-bold text-slatebg ${className}`}
      style={{
        '--avatar-size': `${size}px`,
        background: avatarColor(name),
        fontSize: `max(10px, calc(var(--avatar-size) * 0.36))`,
      } as CSSProperties}
    >
      {initials(name)}
    </span>
  );
}
