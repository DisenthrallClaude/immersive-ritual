/**
 * 摄像头接入。
 *
 * 画面从头到尾只存在于这个 video 元素和 GPU 纹理里：没有任何一处
 * 把帧数据编码、上传或写盘。这不是"我们不这么做"，是代码里根本没有
 * 那条路径——整个工程没有一次网络写请求。
 */

export type CameraFailure = 'denied' | 'absent' | 'insecure' | 'error';

export interface CameraResult {
  ok: boolean;
  video?: HTMLVideoElement;
  reason?: CameraFailure;
}

export class Camera {
  readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;

  constructor() {
    const v = document.createElement('video');
    v.playsInline = true;
    v.muted = true;
    v.autoplay = true;
    // 视频元素本身永远不可见，只作为 GPU 的取帧源
    v.style.position = 'fixed';
    v.style.opacity = '0';
    v.style.pointerEvents = 'none';
    v.style.width = '1px';
    v.style.height = '1px';
    v.style.left = '-10px';
    v.style.top = '-10px';
    this.video = v;
    document.body.appendChild(v);
  }

  async start(width: number, height: number): Promise<CameraResult> {
    if (!window.isSecureContext) return { ok: false, reason: 'insecure' };
    if (!navigator.mediaDevices?.getUserMedia) return { ok: false, reason: 'absent' };
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: width },
          height: { ideal: height },
          facingMode: 'user',
          frameRate: { ideal: 30, max: 60 },
        },
        audio: false,
      });
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') return { ok: false, reason: 'denied' };
      if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') {
        return { ok: false, reason: 'absent' };
      }
      return { ok: false, reason: 'error' };
    }

    this.video.srcObject = this.stream;
    await new Promise<void>((resolve) => {
      if (this.video.readyState >= 2) return resolve();
      this.video.onloadeddata = () => resolve();
    });
    try {
      await this.video.play();
    } catch {
      return { ok: false, reason: 'error' };
    }
    return { ok: true, video: this.video };
  }

  get aspect(): number {
    const w = this.video.videoWidth || 16;
    const h = this.video.videoHeight || 9;
    return w / h;
  }

  get ready(): boolean {
    return !!this.stream && this.video.readyState >= 2 && this.video.videoWidth > 0;
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
