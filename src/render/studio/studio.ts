/**
 * The sprite studio: procedurally built 3D models are lit (a warm sun with
 * crisp shadows, a dome of shadowed sky lights for soft occlusion, contact
 * shading on the ground, filmic tone mapping) and rendered once, through a
 * camera that matches the game's 2:1 isometric projection exactly, into
 * sprite canvases. The game itself keeps drawing in Canvas 2D; the studio only
 * produces the pictures it blits.
 *
 * World frame: x = tile x, z = tile y, y = up; one unit = one tile. A sprite's
 * anchor (ax, ay) in iso pixels is where the world origin lands.
 */
import * as THREE from 'three';
import { SPRITE_SCALE, type Sprite } from '../art/paint';

/** Screen pixels (zoom 1) per camera unit: a tile step of 1 is 32 px across. */
const PX = 32 * Math.SQRT2;
/** Camera elevation for a 2:1 diamond: sin(30°) = ½. */
const ELEVATION = Math.PI / 6;

/** Layer for the ground pass (shadow catcher and contact shading). */
const GROUND = 2;

export class Studio {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private sun = new THREE.DirectionalLight(0xffe7c4, 3.4);
  /** Shadowed lights spread over the sky: soft occlusion in recesses, under eaves and between buildings. */
  private sky: THREE.DirectionalLight[] = [];
  private bounce = new THREE.HemisphereLight(0xc9dcff, 0x7a6644, 0.42);
  private catcher: THREE.Mesh;
  /** Contact shading on the ground around each model (a blurred top-down silhouette). */
  private contact: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private contactCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private contactTarget = new THREE.WebGLRenderTarget(CONTACT, CONTACT);
  private contactCanvas = document.createElement('canvas');
  private blurCanvas = document.createElement('canvas');
  private contactTexture: THREE.CanvasTexture;
  private silhouette = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    clippingPlanes: [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0.5), new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.055)],
  });

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.localClippingEnabled = true;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(CANVAS, CANVAS, false);

    const d = 60;
    this.camera.position.set(d, d * Math.SQRT2 * Math.tan(ELEVATION), d);
    this.camera.lookAt(0, 0, 0);

    this.scene.add(this.bounce);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.015;
    this.sun.shadow.radius = 2;
    // lights are gathered per camera layer: the ground pass needs the sun too
    this.sun.layers.enable(GROUND);
    this.scene.add(this.sun, this.sun.target);

    // the sky dome: rings of dim, cool, shadow-casting lights
    const rings: [number, number, number][] = [
      [Math.PI / 2.05, 1, 0.4],
      [(56 * Math.PI) / 180, 5, 0.22],
      [(24 * Math.PI) / 180, 6, 0.13],
    ];
    for (const [el, n, power] of rings)
      for (let i = 0; i < n; i++) {
        const az = (i / n) * Math.PI * 2 + el;
        const l = new THREE.DirectionalLight(0xd6e4ff, power);
        l.userData.dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
        l.castShadow = true;
        l.shadow.mapSize.set(512, 512);
        l.shadow.bias = -0.002;
        l.shadow.normalBias = 0.03;
        l.shadow.radius = 4;
        this.sky.push(l);
        this.scene.add(l, l.target);
      }

    this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.36 }));
    this.catcher.rotation.x = -Math.PI / 2;
    this.catcher.position.y = 0.001;
    this.catcher.receiveShadow = true;
    this.catcher.layers.set(GROUND);
    this.scene.add(this.catcher);

    this.contactCanvas.width = this.blurCanvas.width = CONTACT;
    this.contactCanvas.height = this.blurCanvas.height = CONTACT;
    this.contactTexture = new THREE.CanvasTexture(this.blurCanvas);
    this.contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.contactTexture, transparent: true, depthWrite: false, toneMapped: false }));
    this.contact.rotation.x = -Math.PI / 2;
    this.contact.position.y = 0.002;
    this.contact.layers.set(GROUND);
    this.scene.add(this.contact);
    this.contactCam.up.set(0, 0, -1);
  }

  /**
   * Render `root` into a sprite of w×h iso pixels with the world origin at
   * (ax, ay). The ground pass (sun shadow and contact shading) is drawn
   * first, then the model lit by the sun and the shadowed sky. `fast` (unit
   * figures) drops the sky shadows and contact shading.
   */
  render(root: THREE.Object3D, w: number, h: number, ax: number, ay: number, groundShadow = true, fast = false, scale = SPRITE_SCALE): Sprite {
    const cam = this.camera;
    cam.left = -ax / PX;
    cam.right = (w - ax) / PX;
    cam.top = ay / PX;
    cam.bottom = -(h - ay) / PX;
    cam.updateProjectionMatrix();

    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = o.userData.noShadow !== true;
        o.receiveShadow = true;
      }
    });
    this.scene.add(root);
    root.updateMatrixWorld(true);

    // fit the shadow frusta around the model
    const box = new THREE.Box3().setFromObject(root);
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const r = Math.max(0.5, size.length() * 0.6);
    const aim = (l: THREE.DirectionalLight, dir: THREE.Vector3, k: number) => {
      l.position.set(c.x + dir.x * 14, c.y + dir.y * 14, c.z + dir.z * 14);
      l.target.position.copy(c);
      const sc = l.shadow.camera;
      sc.left = -r * k;
      sc.right = r * k;
      sc.top = r * k;
      sc.bottom = -r * k;
      sc.near = 0.5;
      sc.far = 40;
      sc.updateProjectionMatrix();
    };
    aim(this.sun, SUN, 1.5);
    for (const l of this.sky) aim(l, l.userData.dir as THREE.Vector3, 1.2);

    const r3 = this.renderer;
    const pw = Math.min(CANVAS, Math.ceil(w * scale));
    const ph = Math.min(CANVAS, Math.ceil(h * scale));

    // small, numerous figures skip the occlusion work: sun shadow only
    for (const l of this.sky) l.castShadow = !fast;
    this.contact.visible = groundShadow && !fast;
    if (groundShadow && !fast) this.bakeContact(root, box);

    r3.setRenderTarget(null);
    r3.setViewport(0, CANVAS - ph, pw, ph);
    r3.setScissor(0, CANVAS - ph, pw, ph);
    r3.setScissorTest(true);
    r3.autoClear = false;
    r3.clear();
    // 1. the ground: sun shadow and contact shading. Shadow maps only take
    // casters on the camera's layers, so the model is drawn here too; pass 2
    // paints over it.
    if (groundShadow) {
      for (const l of this.sky) l.visible = false;
      cam.layers.set(0);
      cam.layers.enable(GROUND);
      r3.render(this.scene, cam);
      r3.clearDepth();
    }
    // 2. the model, lit by the sun and the sky
    for (const l of this.sky) l.visible = true;
    cam.layers.set(0);
    r3.render(this.scene, cam);
    r3.autoClear = true;

    this.scene.remove(root);
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });

    const out = document.createElement('canvas');
    out.width = pw;
    out.height = ph;
    out.getContext('2d')?.drawImage(r3.domElement, 0, 0, pw, ph, 0, 0, pw, ph);
    this.rendered++;
    return { canvas: out, w, h, ax, ay };
  }

  /** Render the model's footprint from above, blur it, and lay it on the ground as soft shading. */
  private bakeContact(root: THREE.Object3D, box: THREE.Box3): void {
    const m = 0.35;
    const x0 = box.min.x - m;
    const x1 = box.max.x + m;
    const z0 = box.min.z - m;
    const z1 = box.max.z + m;
    const side = Math.max(x1 - x0, z1 - z0);
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const cc = this.contactCam;
    cc.left = -side / 2;
    cc.right = side / 2;
    cc.top = side / 2;
    cc.bottom = -side / 2;
    cc.position.set(cx, 50, cz);
    cc.lookAt(cx, 0, cz);
    cc.updateProjectionMatrix();

    const r3 = this.renderer;
    const shadows = r3.shadowMap.enabled;
    r3.shadowMap.enabled = false;
    this.scene.overrideMaterial = this.silhouette;
    r3.setRenderTarget(this.contactTarget);
    r3.setScissorTest(false);
    r3.setClearColor(0x000000, 0);
    r3.clear();
    r3.render(this.scene, cc);
    this.scene.overrideMaterial = null;
    r3.shadowMap.enabled = shadows;
    r3.setRenderTarget(null);

    const px = new Uint8Array(CONTACT * CONTACT * 4);
    r3.readRenderTargetPixels(this.contactTarget, 0, 0, CONTACT, CONTACT, px);
    const ctx = this.contactCanvas.getContext('2d');
    const out = this.blurCanvas.getContext('2d');
    if (!ctx || !out) return;
    const img = ctx.createImageData(CONTACT, CONTACT);
    for (let y = 0; y < CONTACT; y++) {
      const src = (CONTACT - 1 - y) * CONTACT * 4;
      const dst = y * CONTACT * 4;
      for (let x = 0; x < CONTACT; x++) {
        img.data[dst + x * 4 + 3] = px[src + x * 4] ?? 0;
      }
    }
    ctx.putImageData(img, 0, 0);
    // two blur widths: a tight dark rim and a wide soft falloff
    const k = CONTACT / side;
    out.clearRect(0, 0, CONTACT, CONTACT);
    out.filter = `blur(${(0.07 * k).toFixed(1)}px)`;
    out.globalAlpha = 0.7;
    out.drawImage(this.contactCanvas, 0, 0);
    out.filter = `blur(${(0.24 * k).toFixed(1)}px)`;
    out.globalAlpha = 0.6;
    out.drawImage(this.contactCanvas, 0, 0);
    out.filter = 'none';
    out.globalAlpha = 1;
    this.contactTexture.needsUpdate = true;
    this.contact.scale.set(side, side, 1);
    this.contact.position.set(cx, 0.002, cz);
  }

  /** Renders done so far (for budgeting lazy work). */
  rendered = 0;
}

/** Resolution of the contact-shading bake. */
const CONTACT = 192;

/** Direction towards the sun: from screen upper-left, fairly high. */
const SUN = new THREE.Vector3(-0.62, 0.95, 0.32).normalize();
/** Size of the shared WebGL canvas; every sprite is rendered into its top-left corner. */
const CANVAS = 1024;

let instance: Studio | null | undefined;

/** The shared studio, or null where WebGL is unavailable (the 2D art is used instead). */
export function studio(): Studio | null {
  if (instance !== undefined) return instance;
  instance = null;
  if (typeof document === 'undefined') return null;
  if (typeof location !== 'undefined' && /[?&]art=2d(&|$)/.test(location.search)) return null;
  try {
    const canvas = document.createElement('canvas');
    if (!canvas.getContext('webgl2') && !canvas.getContext('webgl')) return null;
    instance = new Studio(document.createElement('canvas'));
  } catch {
    instance = null;
  }
  return instance;
}
