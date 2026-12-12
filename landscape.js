import * as THREE from 'three';

const earthRadius = 6371000;
const sampleCount = 384;

export async function fetchElevation(url) {
  const response=await fetch(url);
  if(!response.ok)throw new Error('Elevation data unavailable: '+url);
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength!==sampleCount*sampleCount*4)throw new Error('Unexpected elevation grid size');
  return new Float32Array(bytes);
}

function elevation(grid, span, x, z) {
  const u = THREE.MathUtils.clamp((x/span+.5)*(sampleCount-1),0,sampleCount-1);
  const v = THREE.MathUtils.clamp((z/span+.5)*(sampleCount-1),0,sampleCount-1);
  const i=Math.floor(u),j=Math.floor(v);
  const right=Math.min(i+1,sampleCount-1),bottom=Math.min(j+1,sampleCount-1);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(grid[j*sampleCount+i],grid[j*sampleCount+right],u-i),
    THREE.MathUtils.lerp(grid[bottom*sampleCount+i],grid[bottom*sampleCount+right],u-i),v-j);
}

export function createLandscape(scene, imagery, relief, fade, compact) {
  const measuredSpans=[555000,165000,17600];
  // The data mosaics were cropped around 25.15 N, 73.47 E. Sample
  // from the temple's actual position within those same mosaics.
  const siteOffset=new THREE.Vector2(285,3810);
  const sample=(level,x,z)=>elevation(relief[level],measuredSpans[level],x+siteOffset.x,z+siteOffset.y);
  const base=sample(2,0,0);
  const elevationAt=(x,z)=>{
    const edge=Math.max(Math.abs(x),Math.abs(z));
    let ground=sample(0,x,z);
    for(let level=1;level<measuredSpans.length;level++){
      const span=measuredSpans[level];
      const sampleEdge=Math.max(Math.abs(x+siteOffset.x),Math.abs(z+siteOffset.y));
      const weight=(1-fade(span*.34,span*.47,edge))*(1-fade(span*.40,span*.49,sampleEdge));
      if(weight>0)ground=THREE.MathUtils.lerp(ground,sample(level,x,z),weight);
    }
    const curvature=(x*x+z*z)/(2*earthRadius);
    return (ground-base)*fade(27,125,Math.hypot(x,z))*(1-fade(232000,277000,edge))-curvature;
  };
  const weather={value:0};
  const wideFade={value:0};
  const regionalFade={value:0};
  const nearFade={value:0};
  const bounds=[1850000,555000,165000,17600,750];
  const divisionsFor=[88,128,148,compact?142:216,compact?78:112];
  const meshes=bounds.map((span,level)=>{
    const geometry=new THREE.PlaneGeometry(span,span,divisionsFor[level],divisionsFor[level]);
    geometry.rotateX(-Math.PI/2);
    const position=geometry.attributes.position;
    for(let i=0;i<position.count;i++){
      const x=position.getX(i), z=position.getZ(i);
      const height=elevationAt(x,z)+[-640,-270,-117,-8,-.045][level];
      position.setY(i,height);
    }
    geometry.computeVertexNormals();
    const material=new THREE.MeshStandardMaterial({roughness:.94,transparent:true,color:0xffffff});
    material.customProgramCacheKey=()=> 'measured-ground-'+level;
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{planetDay:{value:imagery.earth},satelliteRegion:{value:imagery.region}, satelliteWide:{value:imagery.wide},wideFade,
        satelliteSite:{value:imagery.site},satelliteClose:{value:imagery.close},siteOffset:{value:siteOffset},groundStone:{value:imagery.soil},regionFade:regionalFade,nearFade,weather});
      shader.vertexShader='varying vec3 groundPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ngroundPoint=position;');
      shader.fragmentShader=`varying vec3 groundPoint;
      uniform sampler2D planetDay, satelliteWide, satelliteRegion, satelliteSite, satelliteClose, groundStone;
      uniform float wideFade, regionFade, nearFade, weather;
      uniform vec2 siteOffset;
      float edge(vec2 p,float span){
        return 1.-smoothstep(span*.36,span*.49,max(abs(p.x),abs(p.y)));
      }
      `+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 p=groundPoint.xz;
        vec2 mapped=p+siteOffset;
        vec2 dir=vec2(mapped.x,-mapped.y);
        vec3 global=texture2D(planetDay,vec2(.70408,.63972)+dir/vec2(36300000.,40300000.)).rgb;
        vec3 wide=texture2D(satelliteWide,clamp(.5+dir/555000.,.0,1.)).rgb;
        vec3 regional=texture2D(satelliteRegion,clamp(.5+dir/165000.,.0,1.),-.24).rgb;
        vec3 site=texture2D(satelliteSite,clamp(.5+dir/17600.,.0,1.),-.40).rgb;
        float region=edge(p,165000.)*edge(mapped,165000.)*regionFade;
        float near=edge(p,17600.)*edge(mapped,17600.)*nearFade;
        vec3 earth=mix(global,wide,edge(p,555000.)*edge(mapped,555000.)*wideFade);
        earth=mix(mix(earth,regional,region),site,near);
        vec2 closeUV=clamp(.5+vec2(p.x,-p.y)/6400.,.001,.999);
        vec3 closeMap=texture2D(satelliteClose,closeUV,-.62).rgb;
        vec2 texel=vec2(1./1280.,0.);
        vec3 neighbours=(texture2D(satelliteClose,closeUV+texel,-.62).rgb+
          texture2D(satelliteClose,closeUV-texel,-.62).rgb+
          texture2D(satelliteClose,closeUV+texel.yx,-.62).rgb+
          texture2D(satelliteClose,closeUV-texel.yx,-.62).rgb)*.25;
        closeMap+=clamp((closeMap-neighbours)*.7,vec3(-.048),vec3(.048));
        float closeWeight=edge(p,6400.)*(1.-smoothstep(3900.,12800.,cameraPosition.y));
        earth=mix(earth,closeMap,closeWeight);

        ${level>=3?`vec3 fine=texture2D(groundStone,p/5.2).rgb;
        vec3 middle=texture2D(groundStone,mat2(.8,-.6,.6,.8)*(p+vec2(83.4,67.1))/51.8).rgb;
        vec3 mottling=texture2D(groundStone,mat2(.6,.8,-.8,.6)*(p-vec2(42.1,77.4))/21.5).rgb;
        float distanceToGround=distance(cameraPosition,groundPoint);
        float micro=1.-smoothstep(55.,410.,distanceToGround);
        float detail=1.-smoothstep(520.,6300.,distanceToGround);
        vec3 ridgeTexture=texture2D(groundStone,mat2(.62,-.78,.78,.62)*(p+vec2(713.,421.))/134.,-.35).rgb;
        float ridge=dot(ridgeTexture,vec3(.2126,.7152,.0722));
        earth*=mix(1.,clamp(.68+ridge*1.10,.76,1.27),detail);
        float contrast=dot(middle*.57+mottling*.43,vec3(.2126,.7152,.0722));
        earth*=mix(1.,clamp(.66+contrast*1.36,.65,1.42),detail);
        earth*=mix(vec3(1.),mix(vec3(.8),fine*1.94,.49),micro);
        `:''}
        // Feather the physical mesh boundary as well as its texture.
        // A hard mesh edge shows up as a diagonal seam when viewed from orbit.
        float meshEdge=1.-smoothstep(${(span*.37).toFixed(1)},${(span*.495).toFixed(1)},max(abs(p.x),abs(p.y)));
        diffuseColor.a*=meshEdge;
        diffuseColor.rgb=earth*(1.-weather*.12);

      `);
    };
    const mesh=new THREE.Mesh(geometry,material);
    // Overlapping translucent LOD rings never write a partial depth mask.
    // That avoids holes when two relief grids cross during a transition.
    material.depthWrite=level===4;
    mesh.receiveShadow=level===4;
    mesh.renderOrder=level+1;
    scene.add(mesh);
    return mesh;
  });
  return {
    elevationAt,
    update(altitude) {
      wideFade.value=1-fade(150000,680000,altitude);
      regionalFade.value=1-fade(44000,175000,altitude);
      nearFade.value=1-fade(8500,34500,altitude);
      weather.value=fade(4600,17500,altitude)*(1-fade(26000,77000,altitude));
      const opacity=[1-fade(230000,470000,altitude),wideFade.value,regionalFade.value,nearFade.value,1];
      meshes.forEach((mesh,i)=>{
        mesh.visible=opacity[i]>.002 && (i!==4 || altitude<4300);
        mesh.material.opacity=opacity[i];
      });
    }
  };
}

// Distant canopies use a transparent view rendered from the same tree
// mesh as the near courtyard trees. The Sentinel image supplies their
// ground cover mask, while measured elevation anchors them to the ridges.
export function createForest(scene, site, silhouette, elevationAt, compact) {
  const size=320;
  const mask=document.createElement('canvas');
  mask.width=mask.height=size;
  const ctx=mask.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(site.image,0,0,size,size);
  const rgba=ctx.getImageData(0,0,size,size).data;
  let seed=709737;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const vertices=[],heights=[],tones=[];
  const step=compact?14:11;
  for(let tx=-3050;tx<3050;tx+=step){
    for(let tz=-3050;tz<3050;tz+=step){
      const x=tx+random()*step,z=tz+random()*step;
      const radius=Math.hypot(x,z);
      if(radius<42)continue;
      if(radius<260&&random()<.55)continue;
      if(radius>2400&&random()<.22)continue;
      const u=Math.round((.5+x/6400)*(size-1)),v=Math.round((.5+z/6400)*(size-1));
      const n=(u+v*size)*4;
      const r=rgba[n],g=rgba[n+1],b=rgba[n+2];
      const wooded=Math.min(1,Math.max(0,(g-r*.94+6)/19));
      const chance=wooded*(1-Math.max(0,(r+g+b-278)/220));
      if(g<28||random()>chance*.88)continue;
      const height=radius>260?5.8+random()*8.4:3.5+random()*6.4;
      vertices.push(x,elevationAt(x,z)+height*.46,z);
      heights.push(height);
      tones.push(.84+random()*.39);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('treeHeight',new THREE.Float32BufferAttribute(heights,1));
  geometry.setAttribute('tone',new THREE.Float32BufferAttribute(tones,1));
  const material=new THREE.ShaderMaterial({
    uniforms:{treeMap:{value:silhouette},pixelHeight:{value:540},amount:{value:0}},
    vertexShader:`
      attribute float treeHeight,tone;
      varying float visibility,shade,range;
      uniform float pixelHeight,amount;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vec4 at=modelViewMatrix*vec4(position,1.);
        range=-at.z;
        shade=tone;
        visibility=smoothstep(33.,57.,range)*(1.-smoothstep(3800.,6200.,range))*amount;
        float pixels=treeHeight*pixelHeight*projectionMatrix[1][1]/max(range*2.,.001);
        gl_PointSize=clamp(pixels,1.,65.);
        visibility*=smoothstep(.48,1.35,pixels);
        if(visibility<.41){
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        gl_Position=projectionMatrix*at;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader:`
      uniform sampler2D treeMap;
      varying float visibility,shade,range;
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        vec4 tree=texture2D(treeMap,vec2(gl_PointCoord.x,1.-gl_PointCoord.y));
        float coverage=tree.a*visibility;
        if(coverage<.41)discard;
        vec3 air=vec3(.31,.36,.34);
        vec3 colour=mix(tree.rgb*shade*1.15,air,smoothstep(750.,5800.,range)*.46);
        gl_FragColor=vec4(colour,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const trees=new THREE.Points(geometry,material);
  scene.add(trees);
  return {
    resize(pixelHeight){material.uniforms.pixelHeight.value=pixelHeight;},
    update(altitude){
      const amount=1-THREE.MathUtils.smoothstep(altitude,1750,4400);
      trees.visible=amount>.025;
      material.uniforms.amount.value=amount;
    }
  };
}

export function createCourtyard(scene, imagery, tree, elevationAt, treeCount) {
  const paving=new THREE.MeshStandardMaterial({
    color:0xe9ddd0,map:imagery.pavingColor,normalMap:imagery.pavingNormal,
    roughnessMap:imagery.pavingARM,aoMap:imagery.pavingARM,roughness:.87,aoMapIntensity:.65,
    normalScale:new THREE.Vector2(.59,.59)
  });
  const tile = new THREE.Mesh(new THREE.BoxGeometry(19,.13,19),paving);
  tile.position.set(0,-.064,4);
  tile.receiveShadow=true;
  scene.add(tile);
  const parts=[tile];
  if(!tree)return parts;
  tree.updateMatrixWorld(true);
  const samples=[];
  let seed=2489;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(let i=0;i<treeCount;i++){
    const side=i%2?1:-1;
    const x=side*(9.3+Math.pow(random(),1.4)*33);
    const z=-47+random()*57;
    samples.push({x,z,y:elevationAt(x,z),size:1.0+random()*.64,angle:random()*6.283});
  }
  const pose=new THREE.Object3D();
  const matrix=new THREE.Matrix4();
  tree.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const foliage=/leaves/i.test(mesh.material.name);
    const instances=new THREE.InstancedMesh(mesh.geometry,mesh.material,samples.length);
    mesh.material.side=foliage?THREE.DoubleSide:THREE.FrontSide;
    instances.castShadow=true;
    instances.receiveShadow=true;
    samples.forEach(({x,y,z,size,angle},i)=>{
      pose.position.set(x,y,z);
      pose.rotation.y=angle;
      pose.scale.setScalar(size);
      pose.updateMatrix();
      matrix.multiplyMatrices(pose.matrix,mesh.matrixWorld);
      instances.setMatrixAt(i,matrix);
    });
    parts.push(instances);
    scene.add(instances);
  });
  return parts;
}

export function finishMarble(mesh, normal, roughness) {
  const material=mesh.material;
  material.metalness=0;
  material.roughness=.73;
  material.color.multiplyScalar(.82);
  material.envMapIntensity=.76;
  material.customProgramCacheKey=()=> 'marble-weathering';
  material.onBeforeCompile=shader=>{
    shader.uniforms.marbleRough={value:roughness};
    shader.uniforms.marbleNormal={value:normal};
    shader.vertexShader='varying vec3 marblePoint;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nmarblePoint=position;');
    shader.fragmentShader='uniform sampler2D marbleRough,marbleNormal;varying vec3 marblePoint;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        vec2 stoneUV=vec2(marblePoint.x+marblePoint.z*.62,marblePoint.y+marblePoint.z*.48)*7.2;
        float stone=texture2D(marbleRough,stoneUV).g;
        roughnessFactor=mix(roughnessFactor,.48+stone*.37,.66);
        diffuseColor.rgb*=.83+stone*.26;
      `)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec2 relief=texture2D(marbleNormal,stoneUV*1.51).xy*2.-1.;
        normal=normalize(normal+vec3(relief*.105,0.));
      `);
  };
}
