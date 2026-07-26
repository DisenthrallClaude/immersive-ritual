/**
 * 归一化手部坐标 → 屏幕像素 的统一映射。
 *
 * 2D 骨架层和 3D 场景层必须共用同一个映射，否则"指尖亮起的位置"
 * 和"符文被锁定的位置"会差开，用户会觉得系统在瞎判。
 *
 * 采用 cover 拟合：视频画面按比例铺满窗口、超出部分裁掉。
 * 不用拉伸，是因为拉伸会让手的横向移动和纵向移动速度感不一致。
 */

export class Projection {
  /** 屏幕宽高（CSS 像素） */
  width = 1;
  height = 1;
  /** 视频宽高比 */
  videoAspect = 16 / 9;

  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;

  resize(width: number, height: number, videoAspect: number): void {
    this.width = width;
    this.height = height;
    this.videoAspect = videoAspect;
    const screenAspect = width / height;
    if (screenAspect > videoAspect) {
      // 窗口更宽：以宽为准，上下裁掉
      this.scale = width;
      this.offsetX = 0;
      this.offsetY = (height - width / videoAspect) * 0.5;
    } else {
      this.scale = height * videoAspect;
      this.offsetX = (width - height * videoAspect) * 0.5;
      this.offsetY = 0;
    }
  }

  x(nx: number): number {
    return this.offsetX + nx * this.scale;
  }

  y(ny: number): number {
    return this.offsetY + ny * (this.scale / this.videoAspect);
  }

  /** 归一化长度 → 屏幕像素长度（沿 x） */
  len(n: number): number {
    return n * this.scale;
  }

  /** 屏幕坐标 → 裁剪空间 [-1,1]，供 3D 层把手位打到世界里 */
  ndcX(nx: number): number {
    return (this.x(nx) / this.width) * 2 - 1;
  }

  ndcY(ny: number): number {
    return -((this.y(ny) / this.height) * 2 - 1);
  }
}

export const projection = new Projection();
