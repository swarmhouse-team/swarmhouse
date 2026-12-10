import { useEffect, useState } from 'react';

/** Пути SVG относительно `public/map-icons`. */
export const MAP_ICON_PATHS = {
  rack: 'warehouse-obstacle-svg/rack.svg',
  station: 'warehouse-station-svg/station.svg',
  robot: 'robot-svg/robot-idle-down.svg',
} as const;

export type MapIcon = keyof typeof MAP_ICON_PATHS;

/** Загруженные иконки. Иконка, которая не загрузилась, в объекте отсутствует. */
export type MapIcons = Partial<Record<MapIcon, HTMLImageElement>>;

function loadIcon(path: string) {
  return new Promise<HTMLImageElement | undefined>((resolve) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(undefined);
    image.src = `/map-icons/${path}`;
  });
}

/**
 * Загружает SVG-иконки карты. Вызывается только на клиенте (карта грузится с `ssr: false`).
 * Пока иконки грузятся или не загрузились, возвращается пустой объект: канвас рисует фигуры.
 */
export const useMapIcons = (): MapIcons => {
  const [icons, setIcons] = useState<MapIcons>({});

  useEffect(() => {
    let active = true;
    const entries = Object.entries(MAP_ICON_PATHS) as [MapIcon, string][];

    void Promise.all(
      entries.map(async ([icon, path]) => [icon, await loadIcon(path)] as const),
    ).then((loaded) => {
      if (!active) return;
      const loadedIcons: MapIcons = {};
      for (const [icon, image] of loaded) {
        if (image) loadedIcons[icon] = image;
      }
      setIcons(loadedIcons);
    });

    return () => {
      active = false;
    };
  }, []);

  return icons;
};
