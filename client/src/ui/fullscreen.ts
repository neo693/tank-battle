// 全屏辅助：移动端沉浸游玩（Android Chrome 支持 API + 横屏锁定；iOS Safari 不支持则静默跳过）

type FsDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void>;
};
type FsEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void>;
};

export function isFullscreen(): boolean {
  const d = document as FsDoc;
  return !!(document.fullscreenElement || d.webkitFullscreenElement);
}

/** 切换全屏；进入时尝试锁横屏。必须在用户手势里调用才会被浏览器允许 */
export async function toggleFullscreen(): Promise<void> {
  const el = document.documentElement as FsEl;
  const d = document as FsDoc;
  try {
    if (isFullscreen()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (d.webkitExitFullscreen) await d.webkitExitFullscreen();
      return;
    }
    if (el.requestFullscreen) {
      // navigationUI: hide —— Android Chrome 隐藏浏览器导航栏
      await el.requestFullscreen({ navigationUI: 'hide' });
    } else if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
    } else {
      return; // iOS Safari 不支持，忽略
    }
    // 全屏后锁定横屏（仅部分平台允许，失败静默）
    try {
      const so = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      await so.lock?.('landscape');
    } catch {
      /* 不支持锁定 */
    }
  } catch {
    /* 用户拒绝或浏览器策略限制 */
  }
}