import { WebGLRenderer } from "three";
import { createModel } from "../app/home/models";

const canvas = document.querySelector("canvas");
if (!canvas) throw new Error("Missing cover canvas");
const renderer = new WebGLRenderer({
  canvas,
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(1000, 660, false);
const { scene, camera, pose } = createModel("opening");
camera.top = 184.8;
camera.bottom = -184.8;
camera.updateProjectionMatrix();
pose(0.45, 0, 0, 2);
renderer.render(scene, camera);
canvas.dataset.rendered = "";
