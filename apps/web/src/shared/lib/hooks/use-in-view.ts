import { useEffect, useRef, useState, type RefObject } from 'react';

/**
 * Отслеживает попадание элемента в зону видимости через IntersectionObserver.
 * Возвращает ref и флаг `inView`. Флаг остаётся `true` после первого пересечения:
 * наблюдение отключается сразу, чтобы не перерисовывать контент при прокрутке.
 * Без IntersectionObserver элемент считается видимым сразу.
 */
export const useInView = <T extends HTMLElement>(): [RefObject<T | null>, boolean] => {
  const ref = useRef<T | null>(null);
  // Без IntersectionObserver элемент сразу считается видимым: решаем при инициализации состояния.
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const element = ref.current;
    if (inView || !element) return;

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setInView(true);
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [inView]);

  return [ref, inView];
};
