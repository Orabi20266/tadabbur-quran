/**
 * تثبيت الشاشة: منع التكبير والتصغير بإيماءات اللمس وعجلة الماوس مع Ctrl.
 *
 * ضروري على iOS لأن Safari يتجاهل `user-scalable=no` في بعض الإصدارات،
 * وعلى أندرويد لتوحيد السلوك. لا يمنع التمرير العادي ولا الضغط على الأزرار.
 */
export function installViewportLock(): void {
  if (typeof document === 'undefined') return;

  const prevent = (event: Event) => event.preventDefault();

  // إيماءات التكبير متعددة الأصابع في Safari/iOS.
  document.addEventListener('gesturestart', prevent, { passive: false });
  document.addEventListener('gesturechange', prevent, { passive: false });
  document.addEventListener('gestureend', prevent, { passive: false });

  // تكبير سطح المكتب بعجلة الماوس مع Ctrl.
  window.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey) event.preventDefault();
    },
    { passive: false },
  );
}
