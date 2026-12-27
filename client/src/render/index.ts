import type { CreateRenderer } from './api.ts';
import { drawClubface } from './clubfacePanel.ts';
import { drawMap } from './holeMap.ts';
import { Scene3D } from './scene3d.ts';
import { drawSwingPad } from './swingPad.ts';

/** Plain placeholder graphics. See api.ts for how to replace them. */
export const createRenderer: CreateRenderer = (surfaces) => {
  const scene = new Scene3D(surfaces.scene);
  return {
    render(view, dtSeconds) {
      scene.render(view, dtSeconds);
      drawClubface(surfaces.clubface, view.clubface);
      drawSwingPad(surfaces.swingPad, view.swingPad);
      drawMap(surfaces.map, view);
    },
    dispose() {
      scene.dispose();
    },
  };
};
