'use client';

import React from 'react';
import Image, { type ImageProps } from 'next/image';
import { useCachedImageSrc } from '@/hooks/useCachedImageSrc';

/**
 * Drop-in `next/image` wrapper backed by persistent IndexedDB + 0ms L1 ObjectURL cache.
 */
export function CachedNextImage({
  src,
  alt,
  onLoad,
  onError,
  ...rest
}: Omit<ImageProps, 'src'> & { src: string }) {
  const cached = useCachedImageSrc(src);

  return (
    <Image
      {...rest}
      src={cached.src || src}
      alt={alt}
      onLoad={(e) => {
        cached.onImageLoad();
        onLoad?.(e);
      }}
      onError={(e) => {
        cached.onImageError();
        onError?.(e);
      }}
    />
  );
}

/**
 * Drop-in `<img>` wrapper backed by persistent IndexedDB + 0ms L1 ObjectURL cache.
 */
export function CachedNativeImg({
  src,
  alt = '',
  onLoad,
  onError,
  ...rest
}: React.ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const cached = useCachedImageSrc(src);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...rest}
      src={cached.src || src}
      alt={alt}
      onLoad={(e) => {
        cached.onImageLoad();
        onLoad?.(e);
      }}
      onError={(e) => {
        cached.onImageError();
        onError?.(e);
      }}
    />
  );
}
