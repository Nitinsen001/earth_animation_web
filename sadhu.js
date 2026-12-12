import * as THREE from 'three';

const s = (a, b, t) => THREE.MathUtils.smoothstep(t, a, b);

function clothSurface(rings, material) {
  const points = [];
  const indices = [];
  const uv = [];
  const slices = 72;
  for (const [y, rx, rz, fold, offset] of rings) {
    for (let i = 0; i <= slices; i++) {
      const angle = i / slices * Math.PI * 2;
      const ridges = Math.sin(11 * angle + y * 2.4) * .49
        + Math.sin(19 * angle - y * 5) * .19 + Math.sin(6 * angle + y * 11) * .32;
      const radius = 1 + ridges * fold;
      uv.push(i/slices*3,y*4);
      points.push(rx * Math.cos(angle) * radius, y + fold * .022 * Math.sin(3 * angle), offset + rz * Math.sin(angle) * radius);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let i = 0; i < slices; i++) {
      const a = ring * (slices + 1) + i, b = a + slices + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function restrictBody(mesh) {
  const geometry = mesh.geometry.clone();
  const positions = geometry.attributes.position;
  const source = geometry.index;
  const kept = [];
  const exposed = v => {
    const x = Math.abs(positions.getX(v));
    const y = positions.getY(v);
    return y > 1.475 || y < .137 || x > .213 && y > .91;
  };
  const size = source ? source.count : positions.count;
  for (let i = 0; i < size; i += 3) {
    const a = source ? source.getX(i) : i;
    const b = source ? source.getX(i + 1) : i + 1;
    const c = source ? source.getX(i + 2) : i + 2;
    if (exposed(a) || exposed(b) || exposed(c)) kept.push(a, b, c);
  }
  geometry.setIndex(kept);
  mesh.geometry = geometry;
}

export function createSadhu(model, imagery) {
  const object = new THREE.Group();
  object.add(model);
  object.updateMatrixWorld(true);
  const get = name => model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
  const spine = get('spine03');
  const neck = get('neck02');
  if (!spine?.isBone || !neck?.isBone) throw new Error('The Sadhu skeleton is missing its spine or neck.');
  const baseSpine = spine.quaternion.clone();
  const baseNeck = neck.quaternion.clone();

  const skin = new THREE.MeshPhysicalMaterial({color:0xeed5bd,map:imagery.skin,roughness:.55,clearcoat:.09,clearcoatRoughness:.66,sheen:.16,sheenColor:0xbb866e});
  skin.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 skinDetail;\n' + shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nskinDetail=position;');
    shader.fragmentShader = 'varying vec3 skinDetail;\n' + shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float grain=fract(sin(dot(floor(skinDetail*2400.),vec3(127.1,311.7,76.7)))*43758.5453);
      float warmth=sin(skinDetail.y*112.+sin(skinDetail.z*216.));
      diffuseColor.rgb *= .979 + grain*.032;
      diffuseColor.r *= 1.+warmth*.03;
    `);
  };
  const white = new THREE.MeshPhysicalMaterial({
    color:0xf2ead9,roughness:.88,normalMap:imagery.cotton,normalScale:new THREE.Vector2(.39,.39),sheen:.57,sheenColor:0xc6b89d,sheenRoughness:.94,
    side:THREE.DoubleSide
  });
  const outerWhite = white.clone();
  outerWhite.color.set(0xfaf2e3);
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (mesh.geometry.attributes.position.count > 10000) restrictBody(mesh);
    const eye = materials.some(m => /eyes?|cornea/i.test(m.name));
    if (!eye) mesh.material = materials.length > 1 ? materials.map(m => /eyes?|tooth/i.test(m.name) ? m : skin) : skin;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });

  const dhoti = clothSurface([
    [.093,.191,.143,.21,.009],[.17,.194,.149,.23,.01],[.285,.178,.128,.23,.013],
    [.39,.185,.129,.17,.007],[.52,.167,.131,.23,.011],[.66,.172,.142,.18,.004],
    [.79,.175,.143,.23,-.003],[.895,.157,.136,.15,-.006],[.975,.139,.112,.12,-.012]
  ], white);
  model.add(dhoti);

  const upperWrap = clothSurface([
    [1.008,.168,.15,.25,-.018],[1.055,.18,.154,.22,-.017],[1.132,.18,.155,.18,-.022],
    [1.20,.176,.161,.18,-.031],[1.27,.184,.171,.15,-.036],[1.34,.198,.155,.12,-.027],
    [1.402,.218,.129,.13,-.019],[1.456,.177,.100,.13,-.017],[1.49,.099,.084,.13,-.009],
    [1.51,.067,.068,.085,.006]
  ], outerWhite);
  model.add(upperWrap);
  spine.attach(upperWrap);
  const sashVertices = [], sashIndices = [], sashUV = [];
  for(let row=0;row<=32;row++){
    const u=row/32;
    for(let col=0;col<=12;col++){
      const v=col/12;
      const x=THREE.MathUtils.lerp(.213,-.175,u)+(v-.5)*.119;
      const y=1.472-u*.413+(v-.5)*.029-u*.028*Math.sin(v*Math.PI);
      const z=.158*Math.sin(Math.PI*(.20+u*.68))-.016+(1-u)*.005+Math.cos(v*4*Math.PI)*.009;
      sashVertices.push(x,y,z);
      sashUV.push(v*.72,u*2.4);
      if(row<32&&col<12){
        const i=row*13+col;
        sashIndices.push(i,i+1,i+13,i+1,i+14,i+13);
      }
    }
  }
  const sashShape=new THREE.BufferGeometry();
  sashShape.setAttribute('position',new THREE.Float32BufferAttribute(sashVertices,3));
  sashShape.setAttribute('uv',new THREE.Float32BufferAttribute(sashUV,2));
  sashShape.setIndex(sashIndices);
  sashShape.computeVertexNormals();
  const sash=new THREE.Mesh(sashShape,white);
  sash.castShadow=true;
  model.add(sash);
  spine.attach(sash);

  const arms=['L','R'].map((suffix,i)=>{
    const shoulder=get('upperarm01.'+suffix);
    const elbow=get('lowerarm01.'+suffix);
    const wrist=get('wrist.'+suffix);
    const fingers=Array.from({length:5},(_,index)=>{
      const base=get(`finger${index+1}-1.${suffix}`);
      const joint=get(`finger${index+1}-2.${suffix}`);
      return {base,joint,rest:base?.quaternion.clone()};
    });
    if(!shoulder||!elbow||!wrist||fingers.some(digit=>!digit.base||!digit.joint)){
      throw new Error('The Sadhu skeleton is missing a hand or arm joint.');
    }
    return {shoulder,elbow,wrist,fingers,side:i===0?1:-1,
      rest:[shoulder.quaternion.clone(),elbow.quaternion.clone(),wrist.quaternion.clone()]};
  });

  const world = bone => bone.getWorldPosition(new THREE.Vector3());
  function aim(bone, child, target) {
    const from=world(bone);
    const current=world(child).sub(from).normalize();
    const direction=target.clone().sub(from).normalize();
    const global=bone.getWorldQuaternion(new THREE.Quaternion());
    const parent=bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    bone.quaternion.copy(parent.multiply(new THREE.Quaternion().setFromUnitVectors(current,direction)).multiply(global));
    bone.updateWorldMatrix(false,true);
  }

  function turnPalm(wrist, fingers, direction, amount) {
    const width=world(fingers[1].base).sub(world(fingers[4].base));
    width.addScaledVector(direction,-width.dot(direction)).normalize();
    const inward=new THREE.Vector3(0,0,-1).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()));
    inward.addScaledVector(direction,-inward.dot(direction)).normalize();
    const angle=Math.atan2(direction.dot(width.clone().cross(inward)),width.dot(inward))*amount;
    const global=wrist.getWorldQuaternion(new THREE.Quaternion());
    const parent=wrist.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    wrist.quaternion.copy(parent.multiply(new THREE.Quaternion().setFromAxisAngle(direction,angle)).multiply(global));
    wrist.updateWorldMatrix(false,true);
  }

  function rotateRelative(bone, base, angle) {
    const axis=new THREE.Vector3(1,0,0).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()));
    axis.applyQuaternion(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    bone.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(axis,angle).multiply(base));
  }

  function pose(time) {
    const breathing = Math.sin(time*2.1)*.005;
    const hands = s(17.65,19.32,time);
    const bow = s(19.45,21.22,time);
    rotateRelative(spine,baseSpine,bow*.275+breathing);
    rotateRelative(neck,baseNeck,bow*.21);
    for(const {shoulder,elbow,wrist,rest,fingers} of arms){
      shoulder.quaternion.copy(rest[0]);elbow.quaternion.copy(rest[1]);wrist.quaternion.copy(rest[2]);
      for(const digit of fingers)digit.base.quaternion.copy(digit.rest);
    }
    object.updateMatrixWorld(true);
    for (const {shoulder,elbow,wrist,fingers,side} of arms) {
      const a=world(shoulder),b=world(elbow),c=world(wrist);
      const upper=a.distanceTo(b),lower=b.distanceTo(c);
      const x=THREE.MathUtils.lerp(.231,.016,hands)*side;
      const y=THREE.MathUtils.lerp(.915,1.358,hands);
      const z=THREE.MathUtils.lerp(.081,.288,hands)+bow*.08;
      const wristTarget=model.localToWorld(new THREE.Vector3(x,y-bow*.04,z));
      const fingerTarget=model.localToWorld(new THREE.Vector3(x*THREE.MathUtils.lerp(1,.58,hands),
        y+THREE.MathUtils.lerp(-.11,.13,hands)-bow*.04,z+THREE.MathUtils.lerp(.014,-.06,hands)));
      const pole=model.localToWorld(new THREE.Vector3(side*.37,1.13,.12)).sub(a);
      const direction=wristTarget.clone().sub(a).normalize();
      const extent=THREE.MathUtils.clamp(a.distanceTo(wristTarget), Math.abs(upper-lower)+.002, upper+lower-.001);
      const along=(upper*upper-lower*lower+extent*extent)/(2*extent);
      const sideDirection=pole.addScaledVector(direction,-pole.dot(direction)).normalize();
      const elbowTarget=a.clone().addScaledVector(direction,along).addScaledVector(sideDirection,Math.sqrt(Math.max(0,upper*upper-along*along)));
      aim(shoulder,elbow,elbowTarget);
      aim(elbow,wrist,wristTarget);
      aim(wrist,fingers[2].base,fingerTarget);
      const fingerAxis=world(fingers[2].base).sub(world(wrist)).normalize();
      turnPalm(wrist,fingers,fingerAxis,hands);
      const middleDirection=world(fingers[2].joint).sub(world(fingers[2].base)).normalize();
      for(const [index,digit] of fingers.entries()){
        const origin=world(digit.base);
        const current=world(digit.joint).sub(origin).normalize();
        const towardMiddle=world(fingers[2].base).sub(origin).normalize();
        const targetDirection=middleDirection.clone().addScaledVector(towardMiddle,index===0?.30:.027).normalize();
        current.lerp(targetDirection,hands*(index===0?.84:.82)).normalize();
        aim(digit.base,digit.joint,origin.add(current));
      }
    }
  }
  pose(0);
  return {object,pose};
}
