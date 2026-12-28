import Image from 'next/image';
import type { Ref } from 'react';

// Прозрачный GIF 1×1. Браузер берёт готовые пиксели изображения для setDragImage.
const transparentPixel =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function NativeDragImage({ ref }: { ref: Ref<HTMLImageElement> }) {
  return (
    <Image
      ref={ref}
      src={transparentPixel}
      alt=""
      width={1}
      height={1}
      // Технический атрибут: пиксель нужен до начала перетаскивания.
      // eslint-disable-next-line i18next/no-literal-string
      loading="eager"
      unoptimized
      draggable={false}
      aria-hidden="true"
      className="pointer-events-none absolute size-px"
    />
  );
}
