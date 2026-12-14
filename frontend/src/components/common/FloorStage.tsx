import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { findFloorLook, paintFloor } from '../../constants/floorLooks';

/**
 * The floor and backdrop of a floor look, drawn on its own canvas behind a
 * <model-viewer>. It follows that viewer's camera, so the floor turns with the
 * model. It is not part of the model: framing, shadows, export and AR are untouched.
 */
export const FloorStage: React.FC<{ lookId?: string; viewerId: string }> = ({ lookId, viewerId }) => {
  const look = findFloorLook(lookId);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !look) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // No WebGL to spare: the backdrop alone is shown.
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;';
    host.appendChild(renderer.domElement);

    const texture = new THREE.CanvasTexture(paintFloor(look, 2048));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const floor = new THREE.Mesh(geometry, material);
    const scene = new THREE.Scene();
    scene.add(floor);
    const camera = new THREE.PerspectiveCamera();

    let frame = 0;
    let drawn = '';
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const viewer = document.getElementById(viewerId) as any;
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height || !viewer?.loaded || !viewer.getCameraOrbit) return;

      const orbit = viewer.getCameraOrbit();
      const target = viewer.getCameraTarget();
      const fov = viewer.getFieldOfView();
      const size = viewer.getDimensions();
      const center = viewer.getBoundingBoxCenter();
      const key = [orbit.theta, orbit.phi, orbit.radius, target.x, target.y, target.z, fov, size.x, size.y, size.z, width, height]
        .map((n: number) => n.toFixed(4))
        .join();
      if (key === drawn) return;
      drawn = key;

      // The floor sits under the model's lowest point and grows with the model.
      const reach = Math.max(size.x, size.z, size.y * 0.8) || 1;
      const radius = reach * 3.2;
      floor.scale.set(radius, 1, radius);
      floor.position.set(center.x, center.y - size.y / 2 - size.y * 0.002, center.z);

      const sinPhi = Math.sin(orbit.phi);
      camera.position.set(
        target.x + orbit.radius * sinPhi * Math.sin(orbit.theta),
        target.y + orbit.radius * Math.cos(orbit.phi),
        target.z + orbit.radius * sinPhi * Math.cos(orbit.theta)
      );
      camera.lookAt(target.x, target.y, target.z);
      camera.fov = fov;
      camera.aspect = width / height;
      camera.near = orbit.radius / 100;
      camera.far = orbit.radius + radius * 3;
      camera.updateProjectionMatrix();

      renderer.setSize(width, height, false);
      renderer.render(scene, camera);
    };
    draw();

    return () => {
      cancelAnimationFrame(frame);
      texture.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [look, viewerId]);

  if (!look) return null;
  return <div ref={hostRef} className="floor-stage" style={{ background: look.backdrop }} aria-hidden="true" />;
};
