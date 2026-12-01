import { useState } from 'react';
import { Truck } from 'lucide-react';

export function VehicleImage({
  src,
  alt,
  registration,
  className = '',
}: {
  src: string;
  alt: string;
  registration?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#10243A] to-[#1E3A5F] text-white/90 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Truck className="h-10 w-10 text-blue-300 mb-2" aria-hidden="true" />
        <span className="font-mono text-xs tracking-wider text-slate-200">
          {registration || 'FLEETBRIDGE UNIT'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
