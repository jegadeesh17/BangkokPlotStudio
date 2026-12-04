// In-memory fake of the renderer seam: keeps the last scene and answers picks from a script.
import type { PickTarget, Scene, SceneRenderer } from './scene-types';

export class RecordingRenderer implements SceneRenderer {
  scenes: Scene[] = [];
  destroyed = false;
  /** Called by pick(); tests set it to script what is under the pointer. */
  pickAt: (x: number, y: number) => PickTarget | null = () => null;

  get lastScene(): Scene | undefined {
    return this.scenes[this.scenes.length - 1];
  }

  render(scene: Scene): void {
    this.scenes.push(scene);
  }

  pick(x: number, y: number): PickTarget | null {
    return this.pickAt(x, y);
  }

  destroy(): void {
    this.destroyed = true;
  }
}
