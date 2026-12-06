import React, { useState } from 'react';
import ImageSlot from './ImageSlot';

/**
 * A client's logo as stored in project_details (served at /api/v1/periods/:periodId/logo).
 * Falls back to the editable image slot when no logo is stored or the image cannot be loaded.
 */
export default function ClientLogo({
  url, name, slotId, placeholder = 'Logo',
}: {
  url: string | null | undefined;
  /** client name, for the image's alt text */
  name: string;
  /** ImageSlot id used for the fallback */
  slotId: string;
  placeholder?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || failed === url) return <ImageSlot id={slotId} placeholder={placeholder} fit="contain" />;
  return (
    <img
      src={url}
      alt={`${name} logo`}
      onError={() => setFailed(url)}
      style={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain' }}
    />
  );
}
