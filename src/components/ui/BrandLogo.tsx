import React, { useEffect, useState } from 'react';
import { cn } from '../../lib/utils.ts';

interface BrandLogoProps {
  collapsed?: boolean;
  logoUrl?: string | null;
  companyName?: string;
  inverted?: boolean;
}

export function BrandLogo({
  collapsed = false,
  logoUrl = null,
  companyName = 'Expert Digital',
  inverted = false,
}: BrandLogoProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [logoUrl]);

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      {logoUrl && !imgError ? (
        <img
          src={logoUrl}
          alt={companyName}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-8 w-8 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
        />
      ) : (
        <div
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
            inverted
              ? 'bg-white text-[#101828]'
              : 'bg-[#101828] text-white dark:bg-blue-600 dark:text-white',
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none">
            <path d="M5 6.5H19L15.5 10.5H8.5L5 6.5Z" fill="#2563EB" />
            <path d="M5 12H15L12 15.5H5V12Z" fill={inverted ? '#101828' : '#FFFFFF'} />
            <path d="M5 17.5H19V19.5H5V17.5Z" fill="#7C3AED" />
          </svg>
        </div>
      )}
      {!collapsed && (
        <span
          className={cn(
            'font-display text-[15px] font-bold tracking-tight whitespace-nowrap truncate',
            inverted ? 'text-white' : 'text-[#101828] dark:text-white',
          )}
        >
          {companyName}
        </span>
      )}
    </div>
  );
}
