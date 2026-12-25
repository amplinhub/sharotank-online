// RGBA = clipped depth, unobstructed sector range, absolute X or Z offset
// to the plane of the first voxel face. Moving bodies have no face plane.
export function writeSightRay(data,i,range,depth,wall,planeX,planeZ){
  const k=i*4;
  data[k]=depth;
  data[k+1]=range;
  const terrain=wall<range&&depth>=wall-1e-5;
  data[k+2]=terrain?planeX:0;
  data[k+3]=terrain?planeZ:0;
}

export function injectSight(shader,depths,eye,flashZones,height){
  Object.assign(shader.uniforms,{
    flashZones:{value:flashZones},sightDepth:{value:depths},
    sightOrigin:{value:eye},sightHeight:height
  });
  shader.vertexShader='varying vec3 sightPos;\n'+shader.vertexShader.replace('#include <project_vertex>',
    '#include <project_vertex>\n sightPos=(modelMatrix*vec4(transformed,1.)).xyz;');
  shader.fragmentShader=`varying vec3 sightPos;
    uniform vec3 flashZones[8];
    uniform sampler2D sightDepth;
    uniform vec2 sightOrigin;
    uniform float sightHeight;
    float occlusion(vec4 sampleRay,vec2 offset,float dist){
      // Compare against the actual plane, not the depth of a neighbouring ray.
      float gap=dist-sampleRay.r;
      if(sampleRay.b>0.)gap=abs(offset.x)-sampleRay.b;
      if(sampleRay.a>0.)gap=abs(offset.y)-sampleRay.a;
      float low=1.-smoothstep(.25,1.65,sightPos.y-sightHeight);
      return max(smoothstep(-.035,.075,dist-sampleRay.g),low*smoothstep(.025,.105,gap));
    }
  `+shader.fragmentShader.replace('#include <dithering_fragment>',`
    vec2 deltaSight=sightPos.xz-sightOrigin;
    float distSight=length(deltaSight);
    float binCount=${depths.image.width}.0;
    float bin=(distSight<.001?0.:atan(deltaSight.x,deltaSight.y)/6.28318530718)*binCount-.5;
    float u=(floor(bin)+.5)/binCount;
    float shade=mix(occlusion(texture2D(sightDepth,vec2(fract(u),.5)),deltaSight,distSight),
                    occlusion(texture2D(sightDepth,vec2(fract(u+1./binCount),.5)),deltaSight,distSight),
                    smoothstep(.2,.8,fract(bin)));
    if(sightOrigin.x>=0.&&shade>0.){
      for(int i=0;i<8;i++){
        vec3 f=flashZones[i];
        if(f.z<=0.)break;
        shade*=1.-f.z*(1.-smoothstep(3.65,4.,distance(sightPos.xz,f.xy)));
      }
      gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.028,.047,.09),.56*shade);
      gl_FragColor.rgb+=.021*shade*step(.76,fract(gl_FragCoord.y*.25));
    }
    #include <dithering_fragment>`);
}
