/* Transmet les échantillons du micro au thread principal, par blocs. */
class Recorder extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0][0];
    if (ch) this.port.postMessage(ch.slice());
    return true;
  }
}
registerProcessor('recorder', Recorder);
