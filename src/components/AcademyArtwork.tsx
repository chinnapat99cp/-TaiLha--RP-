import React, { useState } from 'react';
import { EMBLEM_IMAGE_SRC, SEAL_IMAGE_SRC } from '../types';

interface SealProps {
  sizeClass?: string;
  borderClass?: string;
  alt?: string;
}

export const AcademySeal: React.FC<SealProps> = ({
  sizeClass = 'w-10 h-10',
  borderClass = 'border border-bronze-gold',
  alt = 'ตราสำนักศึกษาหลวง',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-jade-field ${borderClass} flex items-center justify-center shrink-0 text-light-secondary-container font-headline font-bold`}
        aria-label={alt}
      >
        學
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-full overflow-hidden ${borderClass} bg-jade-field shrink-0 flex items-center justify-center`}
    >
      <img
        src={SEAL_IMAGE_SRC}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover scale-[1.24]"
      />
    </div>
  );
};

interface EmblemProps {
  className?: string;
  alt?: string;
}

export const AcademyEmblem: React.FC<EmblemProps> = ({
  className = 'w-36 md:w-44',
  alt = 'ธงตราสำนักศึกษาหลวง Imperial Academy',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${className} aspect-[3/4] rounded-sm bg-jade-field border border-bronze-gold flex flex-col items-center justify-center gap-2 text-light-secondary-container`}
        aria-label={alt}
      >
        <div className="w-16 h-16 rounded-full border-2 border-bronze-gold flex items-center justify-center font-headline text-3xl font-bold">
          學
        </div>
        <span className="font-label text-label-sm">สำนักศึกษาหลวง</span>
      </div>
    );
  }

  return (
    <img
      src={EMBLEM_IMAGE_SRC}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} h-auto object-contain rounded-sm`}
    />
  );
};
