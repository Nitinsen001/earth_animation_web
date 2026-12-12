import * as THREE from 'three';
import {GLTFLoader} from './assets/package/examples/jsm/loaders/GLTFLoader.js';
import {createSadhu} from './sadhu.js';
import {RGBELoader} from './assets/package/examples/jsm/loaders/RGBELoader.js';
import {makePlanet, makeCloudVolume, sunDirection} from './atmosphere.js';
import {createLandscape, createCourtyard, createForest, fetchElevation, finishMarble} from './landscape.js';

const radius = 6371000;
const stop = 18;
const end = 21.5;
// Seconds, east, altitude and north, all positions in the same metre-scale world.
const flight = [
  [0, 2900000, 23000000, 5300000],
  [1.8, 2790000, 21700000, 4990000],
  [4.7, 890000, 5660000, 1540000],
  [6.9, 195000, 820000, 340000],
  [9.1, 35500, 114000, 68400],
  [10.7, 6600, 28600, 13000],
  [12.2, 1650, 5750, 3200],
  [13.9, 490, 790, 1120],
  [15.3, 76, 129, 235],
  [16.6, 12.9, 14.5, 42],
  [18, 4.4, 3.05, 16.9]
];

export const duration = end;
export const phaseName = time => time < 4 ? 'Outer space' : time < 8.8 ? 'Approaching Earth' : time < 12.4 ? 'Above India' : time < 17.2 ? 'Arriving at the Jain temple' : 'Temple courtyard';

function slope(values, index) {
  if (!index || index === values.length - 1) return 0;
  const left = (values[index] - values[index - 1]) / (flight[index][0] - flight[index - 1][0]);
  const right = (values[index + 1] - values[index]) / (flight[index + 1][0] - flight[index][0]);
  return left * right <= 0 ? 0 : 2 * left * right / (left + right);
}

const logAxes = [1, 2, 3].map(axis => flight.map(frame => Math.log(frame[axis])));
const smooth = (a, b, v) => {
  const q = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return q * q * (3 - 2 * q);
};

export function cameraPosition(time, target = new THREE.Vector3()) {
  const t = Math.max(0, Math.min(stop, time));
  const next = flight.findIndex(row => row[0] > t);
  const i = next < 0 ? flight.length - 2 : next - 1;
  const delta = flight[i + 1][0] - flight[i][0];
  const p = (t - flight[i][0]) / delta;
  const p2 = p * p;
  const p3 = p * p2;
  const values = logAxes.map(axis => Math.exp(
    (2 * p3 - 3 * p2 + 1) * axis[i] + (p3 - 2 * p2 + p) * slope(axis, i) * delta
    + (-2 * p3 + 3 * p2) * axis[i + 1] + (p3 - p2) * slope(axis, i + 1) * delta
  ));
  return target.set(...values);
}

const noise = `
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
}
float fbm(vec2 p){return noise(p)*.55+noise(p*2.11)*.27+noise(p*4.23)*.12+noise(p*8.53)*.06;}
`;

function createSky(scene, environment) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false,
    uniforms: {air:{value:0},nearGround:{value:0},sun:{value:sunDirection},skyPhoto:{value:environment}},
    vertexShader: `varying vec3 direction;void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec3 direction;uniform float air,nearGround;uniform vec3 sun;uniform sampler2D skyPhoto;
      ${noise}
      void main(){
        vec3 d=normalize(direction);
        vec2 uv=vec2(atan(d.z,d.x),asin(d.y));
        vec2 grid=uv*112.;vec2 cell=floor(grid);
        vec2 jitter=vec2(hash(cell+13.),hash(cell-7.))*.7+.15;
        float selected=step(.978,hash(cell+35.));
        float point=length(fract(grid)-jitter);
        float star=(1.-smoothstep(.022,.13,point))*selected*mix(.045,.42,pow(hash(cell-63.),5.));
        float milky=pow(max(0.,1.-abs(d.y+.22*d.x)*4.2),3.)*fbm(uv*5.);
        vec3 space=vec3(.0007,.0015,.0033)+vec3(.002,.004,.010)*milky+vec3(.79,.89,1.)*star;
        vec3 horizon=mix(vec3(.70,.73,.72),vec3(.18,.39,.64),smoothstep(-.13,.65,d.y));
        horizon+=vec3(.7,.48,.23)*pow(max(0.,dot(d,sun)),24.);
        vec2 photo=vec2(fract(atan(d.z,d.x)/6.283185+1.04),asin(max(.045,d.y))/3.14159265+.5);
        vec3 realSky=texture2D(skyPhoto,photo).rgb;
        realSky=realSky/(vec3(1.)+realSky*.58);
        horizon=mix(horizon,realSky,nearGround*smoothstep(.025,.235,d.y)*.72);
        gl_FragColor=vec4(mix(space,horizon,air),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), material);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  scene.add(sky);
  return sky;
}

export async function createVoyage(canvas, {capture = false} = {}) {
  const renderer = new THREE.WebGLRenderer({canvas,antialias:true,logarithmicDepthBuffer:true,powerPreference:'high-performance'});
  const gl=renderer.getContext();
  const adapter=gl.getExtension('WEBGL_debug_renderer_info');
  const software=!!adapter && /swiftshader|llvmpipe|software rasterizer/i.test(gl.getParameter(adapter.UNMASKED_RENDERER_WEBGL));
  const compact=software || window.innerWidth<680 || (navigator.deviceMemory ?? 8)<6;
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.0;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.autoUpdate=false;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene=new THREE.Scene();
  scene.fog=new THREE.FogExp2(0xb4bbc2,.0002);
  const camera=new THREE.PerspectiveCamera(48,1,.12,110000000);
  const ambience=new THREE.HemisphereLight(0xddebff,0x9b8366,.44);
  const sun=new THREE.DirectionalLight(0xffead5,1.69);
  sun.position.copy(sunDirection).multiplyScalar(33);
  sun.castShadow=true;
  sun.shadow.mapSize.setScalar(compact?1024:2048);
  Object.assign(sun.shadow.camera,{left:-17,right:17,top:17,bottom:-17,near:1,far:70});
  sun.shadow.normalBias=.022;
  sun.shadow.bias=-.00014;
  scene.add(ambience,sun,sun.target);
  const textures=new THREE.TextureLoader();
  const loader=new GLTFLoader();
  const image=async (file, color=false, repeat=0)=>{
    const texture=await textures.loadAsync('./assets/'+file);
    if(color)texture.colorSpace=THREE.SRGBColorSpace;
    if(repeat){texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.setScalar(repeat);}
    texture.anisotropy=Math.min(compact?4:12,renderer.capabilities.getMaxAnisotropy());
    return texture;
  };
  const [earthMap,cloudMap,cover,night,indiaMap,wideMap,regionMap,siteMap,closeMap,wideGrid,regionGrid,siteGrid,templeAsset,rig,tree,
    environment,pavingColor,pavingNormal,pavingARM,soil,marbleNormal,marbleRough,skin,cotton,treeFar]=await Promise.all([
    image(capture?'earth-detail.webp':'earth.jpg',true),
    image('clouds.jpg'),image('cloud-cover.webp'),image('black-marble.jpg'),image('earth-india.webp',true),
    image('site-8.webp',true),image('site-9.webp',true),image('site-12.webp',true),image('site-close.webp',true),
    fetchElevation('./assets/site-8.bin'),fetchElevation('./assets/site-9.bin'),fetchElevation('./assets/site-12.bin'),
    loader.loadAsync('./assets/temple.glb'),loader.loadAsync('./assets/rig.glb'),
    loader.loadAsync('./assets/tree/vegetation.gltf'),
    new RGBELoader().loadAsync('./assets/courtyard-light.hdr'),
    image('paving-color.jpg',true,9),image('paving-normal.jpg',false,9),image('paving-arm.jpg',false,9),image('ground-color.jpg',true,1),
    image('marble-normal.jpg',false,1),image('marble-rough.jpg',false,1),
    image('sadhu-skin.webp',true),image('cotton-normal.jpg',false,1),image('tree-far.webp',true)
  ]);
  skin.flipY=false;
  skin.needsUpdate=true;
  environment.mapping=THREE.EquirectangularReflectionMapping;
  scene.environment=environment;
  scene.environmentIntensity=.60;
  scene.environmentRotation.y=-.43;
  const sky=createSky(scene,environment);
  const planet=makePlanet(scene,{day:earthMap,cloud:cloudMap,night,region:indiaMap},compact);
  if(!capture && !compact)image('earth-detail.webp',true).then(texture=>planet.useDetail(texture)).catch(()=>{});
  const imagery={earth:earthMap,wide:wideMap,region:regionMap,site:siteMap,close:closeMap,soil,pavingColor,pavingNormal,pavingARM};
  const landscape=createLandscape(scene,imagery,[wideGrid,regionGrid,siteGrid],smooth,compact);
  const cloudVolume=makeCloudVolume(scene,cover,compact);
  const forest=createForest(scene,closeMap,treeFar,landscape.elevationAt,compact);
  const courtyard=createCourtyard(scene,imagery,tree.scene,landscape.elevationAt,capture?(window.innerWidth<680?11:21):software?5:compact?11:21);
  const temple=new THREE.Group();
  const shrine=templeAsset.scene;
  const box=new THREE.Box3().setFromObject(shrine);
  // Compose a central mandapa and flanking shrines from the carved source mesh.
  for(const [x,z,scale,angle] of [[0,-1.15,5.7,0],[-5.3,-4.5,3.45,.16],[5.3,-4.5,3.45,-.16],[0,-7.05,4.25,0]]){
    const wing=shrine.clone(true);
    wing.scale.setScalar(scale);
    wing.position.set(x,-box.min.y*scale,z);
    wing.rotation.y=angle;
    temple.add(wing);
  }
  const templeMaterials=new Set();
  temple.traverse(obj=>{
    if(obj.isMesh){
      obj.castShadow=true;
      obj.receiveShadow=true;
      if(!templeMaterials.has(obj.material)){
        finishMarble(obj,marbleNormal,marbleRough);
        templeMaterials.add(obj.material);
      }
    }
  });
  // Stepped carved base profiles extend under the side shrines. The
  // roofed central chamber gives the open mandapa a recessed interior.
  const masonry=new THREE.MeshStandardMaterial({color:0xc8b899,roughness:.87,map:pavingColor,
    normalMap:pavingNormal,normalScale:new THREE.Vector2(.22,.22)});
  const sanctumStone=new THREE.MeshStandardMaterial({color:0x746149,roughness:.95,map:pavingColor});
  const baseProfile=[[0,1],[.09,1],[.13,.97],[.19,.97],[.23,.93],[.25,.93]];
  function foundation(width,length,x,z){
    const positions=[],uv=[],indices=[];
    for(const [y,scale] of baseProfile){
      for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
        positions.push(u*width*.5*scale,y,v*length*.5*scale);
        uv.push(u*width/10,v*length/10+y*.5);
      }
    }
    for(let ring=0;ring<baseProfile.length-1;ring++){
      for(let side=0;side<4;side++){
        const a=ring*4+side,b=ring*4+(side+1)%4;
        indices.push(a,a+4,b,b,a+4,b+4);
      }
    }
    const end=(baseProfile.length-1)*4;
    indices.push(end,end+2,end+1,end,end+3,end+2);
    const shape=new THREE.BufferGeometry();
    shape.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    shape.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    shape.setIndex(indices);
    shape.computeVertexNormals();
    const base=new THREE.Mesh(shape,masonry);
    base.position.set(x,-.07,z);
    base.receiveShadow=base.castShadow=true;
    temple.add(base);
  }
  foundation(18.9,14.9,0,-2.25);
  const innerWall=new THREE.Mesh(new THREE.BoxGeometry(3.4,3.5,2.48),sanctumStone);
  innerWall.position.set(0,2.62,-4.24);
  innerWall.castShadow=innerWall.receiveShadow=true;
  temple.add(innerWall);
  scene.add(temple);
  const sadhu=createSadhu(rig.scene,{skin,cotton});
  sadhu.object.position.set(4.66,.02,8.9);
  sadhu.object.rotation.y=-2.0;
  scene.add(sadhu.object);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(1, .56), new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`varying vec2 vUv;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`varying vec2 vUv;
      #include <logdepthbuf_pars_fragment>
      void main(){
      #include <logdepthbuf_fragment>
      float edge=length((vUv-.5)*2.);
      gl_FragColor=vec4(.15,.105,.07,(1.-smoothstep(.08,.92,edge))*.35);
      #include <colorspace_fragment>
      }`
  }));
  contact.rotation.x=-Math.PI/2;
  contact.position.set(4.72,.017,8.92);
  contact.renderOrder=4;
  scene.add(contact);
  const target=new THREE.Vector3();
  const localDirection=new THREE.Vector3();
  const earthCenter=new THREE.Vector3(0,-radius,0);
  const entrance=new THREE.Vector3(.24,2.85,-.85);
  let lastWidth=0,lastHeight=0;
  let shadowPose=-1;
  function applySize(){
    const max=compact?1.3:1.8;
    const base=Math.min(devicePixelRatio||1,max,lastWidth/1800+1);
    renderer.setPixelRatio(capture?1:base*(software?.85:compact?.94:1));
    renderer.setSize(lastWidth,lastHeight,false);
    forest.resize(canvas.height);
  }
  function resize(width,height){
    if(!width||!height||lastWidth===width&&lastHeight===height)return;
    lastWidth=width;lastHeight=height;
    applySize();
    camera.aspect=width/height;
    camera.updateProjectionMatrix();
  }
  function render(time){
    cameraPosition(time,camera.position);
    const height=camera.position.y;
    const orbit=1-smooth(.38,3.85,time);
    const orbitLens=1-smooth(2.15,5.55,time);
    const portrait=camera.aspect<.85;
    const openingFov=portrait
      ? THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2*Math.atan(.22/(.78*camera.aspect))),56,76)
      : 31.5;
    camera.fov=THREE.MathUtils.lerp(portrait?64:48,openingFov,orbitLens);
    // Off-axis framing brings the globe into the same part of the shot
    // as the opening plate without rotating the satellite geography.
    const xOffset=-(portrait?.062:.178)*lastWidth*orbit;
    camera.view={enabled:orbit>.00001,fullWidth:lastWidth,fullHeight:lastHeight,offsetX:xOffset,offsetY:lastHeight*.014*orbit,width:lastWidth,height:lastHeight};
    camera.near=Math.max(.12,height*.0000012);
    camera.far=Math.max(900000,height*5.35+20000000);
    camera.updateProjectionMatrix();
    const atmospheric=1-smooth(11500,175000,height);
    const ground=1-smooth(23500,120000,height);
    const aim=smooth(6.2,17.8,time);
    localDirection.copy(entrance);
    if (camera.aspect<.8) localDirection.x+=1.1*smooth(14,18,time);
    localDirection.sub(camera.position).normalize();
    target.copy(earthCenter).sub(camera.position).normalize().lerp(localDirection,aim).normalize().add(camera.position);
    camera.lookAt(target);
    sky.position.copy(camera.position);
    sky.scale.setScalar(Math.max(10000000,height*1.7));
    sky.material.uniforms.air.value=atmospheric;
    scene.fog.color.setRGB(THREE.MathUtils.lerp(.58,.63,ground),THREE.MathUtils.lerp(.68,.66,ground),THREE.MathUtils.lerp(.80,.62,ground));
    const humidity=smooth(2800,9200,height)*(1-smooth(15800,46000,height));
    scene.fog.density=THREE.MathUtils.lerp(.000000035,.00080,ground)/Math.max(1,height/106)
      + humidity*.0000042;
    sky.material.uniforms.nearGround.value=1-smooth(320,3600,height);
    planet.update(height,smooth);
    landscape.update(height);
    cloudVolume.update(height,time,smooth);
    forest.update(height);
    // The canopy pass handles the aerial approach. Reserve the denser
    // branch meshes for the closer courtyard view.
    courtyard.forEach(obj=>obj.visible=height<(obj.isInstancedMesh?124:4100));
    temple.visible=height<8500;
    sadhu.object.visible=height<75;
    contact.visible=sadhu.object.visible;
    if(sadhu.object.visible)sadhu.pose(time);
    renderer.shadowMap.enabled=height<110;
    if(renderer.shadowMap.enabled){
      const pose=time<17.65?-2:Math.round(Math.min(21.25,time)*8);
      if(pose!==shadowPose){
        shadowPose=pose;
        renderer.shadowMap.needsUpdate=true;
      }
    } else shadowPose=-1;
    renderer.render(scene,camera);
  }
  return {resize,render};
}

