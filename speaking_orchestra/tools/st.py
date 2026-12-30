import supertonic, numpy as np
_t=None
def st(text,voice='F1',steps=8,speed=1.0,seed=None,threads=4):
    global _t
    if _t is None: _t=supertonic.TTS('supertonic-2',model_dir='/tmp/claude-0/models/st2',auto_download=False,intra_op_num_threads=threads,inter_op_num_threads=1)
    if seed is not None: np.random.seed(seed)
    y,d=_t.synthesize(text,_t.get_voice_style(voice),total_steps=steps,speed=speed,lang='ko'); return np.asarray(y).reshape(-1).astype(float),44100
