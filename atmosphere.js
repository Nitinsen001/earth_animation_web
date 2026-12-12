import * as THREE from 'three';

const radius = 6371000;
export const sunDirection = new THREE.Vector3(-.61, .64, .44).normalize();

const worldVertex = `
varying vec3 worldPoint;
varying vec3 worldNormal;
varying vec2 mapUV;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vec4 world=modelMatrix*vec4(position,1.);
  worldPoint=world.xyz;
  worldNormal=normalize(mat3(modelMatrix)*normal);
  mapUV=uv;
  gl_Position=projectionMatrix*viewMatrix*world;
  #include <logdepthbuf_vertex>
}`;

function material(uniforms, body, options={}) {
  return new THREE.ShaderMaterial({
    ...options, uniforms, vertexShader:worldVertex,
    fragmentShader:`
    varying vec3 worldPoint;
    varying vec3 worldNormal;
    varying vec2 mapUV;
    uniform vec3 sunlight;
    #include <logdepthbuf_pars_fragment>
    ${body}`
  });
}

export function makePlanet(scene, {day, cloud, night, region}, compact) {
  const planet = new THREE.Group();
  planet.position.y = -radius - 940;
  const lat = THREE.MathUtils.degToRad(25.1157444);
  const lon = THREE.MathUtils.degToRad(73.4728306);
  const east = new THREE.Vector3(-Math.sin(lon),0,-Math.cos(lon));
  const normal = new THREE.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),-Math.cos(lat)*Math.sin(lon));
  planet.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(east,normal,new THREE.Vector3().crossVectors(east,normal))).invert();
  const sunlight = {value:sunDirection};
  const orbitalOpacity={value:1};
  const surface = new THREE.Mesh(new THREE.SphereGeometry(radius,compact?128:224,compact?84:148), material({
    sunlight, regionDay:{value:region}, orbitalOpacity, daylight:{value:day}, detailDay:{value:day}, detailAmount:{value:0}, cityLights:{value:night}, clouds:{value:cloud}, visibleAmount:{value:1}
  }, `
    uniform sampler2D daylight, regionDay;
    uniform float orbitalOpacity;
    uniform sampler2D detailDay;
    uniform float detailAmount;
    uniform sampler2D cityLights;
    uniform sampler2D clouds;
    uniform float visibleAmount;
    void main(){
      #include <logdepthbuf_fragment>
      vec3 n=normalize(worldNormal), eye=normalize(cameraPosition-worldPoint);
      float sunAngle=dot(n,sunlight);
      float daylightAmount=smoothstep(-.12,.18,sunAngle);
      vec3 albedo=mix(texture2D(daylight,mapUV).rgb,texture2D(detailDay,mapUV).rgb,detailAmount);
      vec2 degrees=mapUV*vec2(360.,180.)-vec2(180.,90.);
      vec2 regionUV=(degrees-vec2(60.,13.))/vec2(28.,24.);
      vec2 border=min(regionUV,1.-regionUV);
      float coverage=smoothstep(.0,.13,min(border.x,border.y));
      float descent=1.-smoothstep(945000.,2030000.,cameraPosition.y);
      vec3 regional=texture2D(regionDay,clamp(regionUV,0.,1.),-.45).rgb;
      float regionalLand=smoothstep(.017,.076,max(max(regional.r,regional.g),regional.b));
      albedo=mix(albedo,regional,coverage*descent*regionalLand*.91);
      float land=1.-smoothstep(.015,.14,albedo.b-albedo.r);
      float ocean=(1.-land)*(1.-smoothstep(.14,.32,albedo.r));
      float shade=texture2D(clouds,mapUV+vec2(-.00085,.0004)).g;
      float reflected=pow(max(0., dot(n,normalize(eye+sunlight))),mix(19.,145.,ocean));
      float horizon=pow(1.-max(0.,dot(n,eye)),3.2);
      vec3 waterTint=mix(vec3(1.008,1.012,.985),vec3(.69,1.19,1.32),ocean*.72);
      vec3 rgb=albedo*waterTint*(.026+pow(max(sunAngle,0.),.76)*1.29)*mix(1.,.74,smoothstep(.16,.89,shade));
      rgb+=vec3(.85,.91,1.)*reflected*ocean*.26*daylightAmount;
      float city=texture2D(cityLights,mapUV).r;
      rgb+=vec3(1.,.64,.28)*pow(city,1.15)*.86*(1.-daylightAmount);
      rgb=rgb*mix(vec3(1.),vec3(.75,.88,1.),horizon*.34);
      rgb+=vec3(.022,.147,.252)*pow(horizon,1.3)*daylightAmount;
      float cloudCover=pow(smoothstep(.16,.96,texture2D(clouds,mapUV,-.55).g),1.55)*orbitalOpacity*.74;
      float light=smoothstep(-.12,.81,sunAngle);
      vec3 cloudColor=mix(vec3(.035,.054,.085),vec3(.91,.94,1.),light);
      rgb=mix(rgb,cloudColor,cloudCover);
      gl_FragColor=vec4(rgb,visibleAmount);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,{transparent:true}));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(radius+105000,144,96), material({
    sunlight, centre:{value:planet.position}, strength:{value:1}
  }, `
    uniform vec3 centre;
    uniform float strength;
    vec2 sphere(vec3 p,vec3 d,float r){
      float b=dot(p,d), c=dot(p,p)-r*r, h=b*b-c;
      if(h<0.)return vec2(1.,-1.);
      h=sqrt(h);return vec2(-b-h,-b+h);
    }
    void main(){
      #include <logdepthbuf_fragment>
      vec3 eye=(cameraPosition-centre)/6371000.;
      vec3 direction=normalize(worldPoint-cameraPosition);
      vec2 air=sphere(eye,direction,1.01648);
      vec2 ground=sphere(eye,direction,1.);
      float start=max(0.,air.x), end=air.y;
      if(ground.x>0.)end=min(end,ground.x);
      float stepSize=max(0.,end-start)/14.;
      vec3 spectral=vec3(2.7,9.8,18.7);
      vec3 scatter=vec3(0.);
      float total=0.;
      float phase=.75*(1.+pow(dot(direction,sunlight),2.));
      for(int i=0;i<14;i++){
        vec3 q=eye+direction*(start+(float(i)+.5)*stepSize);
        float altitude=max(0.,length(q)-1.);
        float density=exp(-altitude/.00124);
        float solar=smoothstep(-.08,.12,dot(normalize(q),sunlight));
        vec3 transmission=exp(-spectral*total);
        scatter+=transmission*spectral*density*stepSize*solar;
        total+=density*stepSize;
      }
      gl_FragColor=vec4(scatter*phase*.83,strength);
      #include <colorspace_fragment>
    }`,{side:THREE.BackSide,transparent:true,depthWrite:false,depthTest:false,blending:THREE.AdditiveBlending}));
  halo.renderOrder=7;
  planet.add(surface,halo);
  scene.add(planet);
  let detailLoaded;
  return {
    useDetail(texture){
      surface.material.uniforms.detailDay.value=texture;
      detailLoaded=performance.now();
    },
    update(altitude, fade){
      if(detailLoaded!==undefined){
        surface.material.uniforms.detailAmount.value=fade(detailLoaded,detailLoaded+650,performance.now());
      }
      surface.material.uniforms.visibleAmount.value=fade(13200,104000,altitude);
      surface.visible=surface.material.uniforms.visibleAmount.value>.002;
      orbitalOpacity.value=fade(110000,465000,altitude);
      halo.material.uniforms.strength.value=fade(1150000,2250000,altitude);
      halo.visible=halo.material.uniforms.strength.value>.002;
    }
  };
}

export function makeCloudVolume(scene, coverageMap, compact) {
  const boxMin=new THREE.Vector3(-80000,1750,-80000);
  const boxMax=new THREE.Vector3(80000,12500,80000);
  const volume=new THREE.Mesh(new THREE.BoxGeometry(160000,10750,160000),material({
    sunlight:{value:sunDirection}, boxMin:{value:boxMin},boxMax:{value:boxMax},
    vapour:{value:0},time:{value:0},coverageMap:{value:coverageMap}
  }, `
    uniform vec3 boxMin;
    uniform vec3 boxMax;
    uniform float vapour;
    uniform sampler2D coverageMap;
    uniform float time;
    float randomCell(vec3 p){
      p=fract(p*.3183099+vec3(.199,.377,.541));
      return fract(dot(p,p.yzx+19.19)*(p.x+p.y+p.z));
    }
    float noise3(vec3 p){
      vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(mix(randomCell(i),randomCell(i+vec3(1,0,0)),f.x),
      mix(randomCell(i+vec3(0,1,0)),randomCell(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(randomCell(i+vec3(0,0,1)),randomCell(i+vec3(1,0,1)),f.x),
      mix(randomCell(i+vec3(0,1,1)),randomCell(i+vec3(1,1,1)),f.x),f.y),f.z);
    }
    float density(vec3 p) {
      vec3 q=(p+vec3(time*13.,0.,time*5.))/2850.;
      vec2 swath=vec2(.51,.49)+vec2(q.x,-q.z)*.015;
      float realCover=texture2D(coverageMap,clamp(swath,.01,.99)).r;
      float sheet=smoothstep(3010.,4380.,p.y)*(1.-smoothstep(7240.,9830.,p.y));
      float wisps=smoothstep(1850.,2580.,p.y)*(1.-smoothstep(2890.,4410.,p.y));
      float broad=noise3(vec3(q.x*.38,q.y*.71,q.z*.44));
      float detail=noise3(q)*.57+noise3(q*2.06)*.27+noise3(q*4.09)*.16;
      float optical=max(0.,realCover*.40+broad*.25+detail*.35-.31);
      return pow(optical,1.32)*(sheet+wisps*.38)*2.32;
    }
    void main(){
      #include <logdepthbuf_fragment>
      vec3 d=normalize(worldPoint-cameraPosition);
      vec3 inv=vec3(1.)/(d+vec3(.0000001));
      vec3 b1=(boxMin-cameraPosition)*inv, b2=(boxMax-cameraPosition)*inv;
      vec3 n=min(b1,b2), f=max(b1,b2);
      float enter=max(0.,max(max(n.x,n.y),n.z));
      float leave=min(min(f.x,f.y),f.z);
      if(leave<=enter)discard;
      const int steps=${compact?18:34};
      float limit=min(leave,enter+83500.);
      float stepSize=(limit-enter)/float(steps), trans=1.;
      vec3 integrated=vec3(0.);
      float offset=randomCell(vec3(gl_FragCoord.xy,1.));
      for(int i=0;i<steps;i++){
        vec3 point=cameraPosition+d*(enter+(float(i)+offset)*stepSize);
        float thick=density(point);
        if(thick>.005){
          float light=exp(-2.8*(density(point+sunlight*960.)+density(point+sunlight*2050.)+density(point+sunlight*3040.)));
          vec3 radiance=mix(vec3(.34,.42,.54),vec3(1.06,1.072,1.07),light);
          float alpha=1.-exp(-thick*stepSize*.00046*vapour);
          integrated+=radiance*alpha*trans;
          trans*=1.-alpha;
          if(trans<.02)break;
        }
      }
      float opacity=1.-trans;
      gl_FragColor=vec4(integrated/max(opacity,.0001),opacity);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,{side:THREE.BackSide,transparent:true,depthWrite:false}));
  volume.position.y=(boxMin.y+boxMax.y)*.5;
  volume.renderOrder=9;
  scene.add(volume);
  return {
    update(altitude,time,fade){
      const amount=fade(620,3100,altitude)*(1-fade(22500,92000,altitude));
      volume.visible=amount>.002;
      volume.material.uniforms.vapour.value=amount;
      volume.material.uniforms.time.value=time;
    }
  };
}

