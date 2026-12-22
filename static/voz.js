/* Corre en el hilo de audio: baja a 16 kHz y entrega paquetes de 100 ms aunque la pantalla esté ocupada. */
class Voz extends AudioWorkletProcessor{
  constructor(){super();this.paso=sampleRate/16000;this.pos=0;this.s=0;this.c=0;this.o=new Int16Array(1600);this.n=0}
  process(i){const x=i[0][0];if(!x)return true;
    for(let k=0;k<x.length;k++){this.s+=x[k];this.c++;this.pos++;if(this.pos>=this.paso){this.pos-=this.paso;this.o[this.n++]=Math.max(-32768,Math.min(32767,this.s/this.c*32767));this.s=this.c=0;if(this.n===1600){this.port.postMessage(this.o.slice());this.n=0}}}
    return true}
}
registerProcessor('voz',Voz);
