#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SerializedFile v22 (Unity 2018.4.12f1) Shader parser for FFVN OB56 1.135.1 Android shader bundle."""
import struct
from ufs import Cur

class ShaderParser22:
    def __init__(self, data, info=None, debug=False):
        self.d = data; self.info = info or {}; self.debug = debug
        self.c = Cur(data)
        self.parse()

    def fv(self):
        c=self.c; return (c.f32(), c.astr())
    def tagmap(self):
        c=self.c; return [(c.astr(), c.astr()) for _ in range(c.i32())]
    def vecparam(self):
        c=self.c; r=(c.i32(), c.i32(), c.i32(), c.s8(), c.s8()); c.align(); return r
    def matparam(self):
        c=self.c; r=(c.i32(), c.i32(), c.i32(), c.s8(), c.s8()); c.align(); return r
    def texparam(self):
        c=self.c; r=(c.i32(), c.i32(), c.i32(), c.u8(), c.s8()); c.align(); return r
    def bufparam(self):
        c=self.c; return (c.i32(), c.i32(), c.i32())
    def structparam(self):
        c=self.c
        name=c.i32(); idx=c.i32(); arr=c.i32(); ssize=c.i32()
        vecs=[self.vecparam() for _ in range(c.i32())]
        mats=[self.matparam() for _ in range(c.i32())]
        return dict(name=name, idx=idx, arr=arr, size=ssize, vecs=vecs, mats=mats)
    def cbuffer(self):
        c=self.c
        name=c.i32()
        mats=[self.matparam() for _ in range(c.i32())]
        vecs=[self.vecparam() for _ in range(c.i32())]
        structs=[self.structparam() for _ in range(c.i32())]
        size=c.i32(); partial=bool(c.u8()); c.align(4)
        return dict(name=name, mats=mats, vecs=vecs, structs=structs, size=size, partial=partial)
    def params(self):
        c=self.c
        vecs=[self.vecparam() for _ in range(c.i32())]
        mats=[self.matparam() for _ in range(c.i32())]
        texs=[self.texparam() for _ in range(c.i32())]
        bufs=[self.bufparam() for _ in range(c.i32())]
        cbs=[self.cbuffer() for _ in range(c.i32())]
        cbb=[self.bufparam() for _ in range(c.i32())]
        uavs=[(c.i32(), c.i32(), c.i32()) for _ in range(c.i32())]
        smp=[(c.u32(), c.i32()) for _ in range(c.i32())]
        return dict(vec=vecs, mat=mats, tex=texs, buf=bufs, cb=cbs, cbb=cbb, uav=uavs, smp=smp)
    def state(self):
        c=self.c; st={}
        st['name']=c.astr()
        st['rtBlend']=[[self.fv() for _ in range(7)] for _ in range(8)]
        st['rtSeparate']=bool(c.u8()); c.align(4)
        for nm in ['zClip','zTest','zWrite','culling','conservative','offsetFactor','offsetUnits','alphaToMask']:
            st[nm]=self.fv()
        st['stencilOp']=[self.fv() for _ in range(4)]
        st['stencilOpFront']=[self.fv() for _ in range(4)]
        st['stencilOpBack']=[self.fv() for _ in range(4)]
        st['stencilReadMask']=self.fv(); st['stencilWriteMask']=self.fv(); st['stencilRef']=self.fv()
        st['fogStart']=self.fv(); st['fogEnd']=self.fv(); st['fogDensity']=self.fv()
        st['fogColor']=([self.fv() for _ in range(4)], c.astr())
        st['fogMode']=c.i32(); st['gpuProgramID']=c.i32()
        st['tags']=self.tagmap(); st['lod']=c.i32()
        st['lighting']=bool(c.u8()); c.align(4)
        return st
    def subprogram(self):
        c=self.c; sp={}
        sp['blobIndex']=c.u32()
        n=c.i32(); ch=[(c.s8(), c.s8()) for _ in range(n)]; c.align(4)
        sp['channels']=ch; sp['sourceMap']=c.i32()
        sp['keywords']=c.u16arr(); c.align(4)
        sp['tier']=c.s8(); sp['gpuType']=c.s8(); c.align(4)
        sp['params']=self.params()
        sp['requirements']=c.i64()
        return sp
    def player_subprogram(self):
        c=self.c
        blob=c.u32(); kw=c.u16arr(); c.align(4)
        req=c.i64(); gt=c.s8(); c.align(4)
        return dict(blobIndex=blob, keywords=kw, requirements=req, gpuType=gt)
    def program(self):
        c=self.c; pr={}
        pr['subPrograms']=[self.subprogram() for _ in range(c.i32())]
        psp=[]
        for _ in range(c.i32()):
            psp.append([self.player_subprogram() for _ in range(c.i32())])
        pr['playerSubPrograms']=psp
        pbi=[]
        for _ in range(c.i32()):
            pbi.append([c.u32() for _ in range(c.i32())])
        pr['parameterBlobIndices']=pbi
        pr['commonParameters']=self.params()
        pr['keywordStateMask']=c.u16arr(); c.align(4)
        return pr
    def parse_pass(self):
        c=self.c; p={}
        nh=c.i32(); p['editorDataHash']=bytes(c.raw(nh*16)); c.align(4)
        p['platforms']=c.u8arr(); c.align(4)
        p['nameIndices']=[(c.astr(), c.i32()) for _ in range(c.i32())]
        p['passType']=c.i32()
        p['state']=self.state()
        p['programMask']=c.u32()
        p['prog']={}
        for nm in ['vp','fp','gp','hp','dp','rp']:
            p['prog'][nm]=self.program()
        p['hasInstancing']=bool(c.u8()); p['hasProceduralInstancing']=bool(c.u8()); c.align(4)
        p['useName']=c.astr(); p['name']=c.astr(); p['texName']=c.astr()
        p['tags']=self.tagmap()
        return p
    def parse_shader(self):
        c=self.c; sh={}
        sh['name']=c.astr()
        pf={}
        props=[]
        for _ in range(c.i32()):
            nm=c.astr(); desc=c.astr(); attrs=c.strarr(); typ=c.i32(); flags=c.u32()
            defv=[c.f32() for _ in range(4)]
            dname=c.astr(); tdim=c.i32()
            props.append(dict(name=nm, desc=desc, attrs=attrs, type=typ, flags=flags, defv=defv, defName=dname, texDim=tdim))
        pf['props']=props
        subshaders=[]
        for _ in range(c.i32()):
            passes=[self.parse_pass() for _ in range(c.i32())]
            ss_tags=self.tagmap(); ss_lod=c.i32()
            subshaders.append(dict(passes=passes, tags=ss_tags, lod=ss_lod))
        pf['subShaders']=subshaders
        pf['keywordNames']=c.strarr()
        pf['keywordFlags']=c.u8arr(); c.align(4)
        pf['name']=c.astr(); pf['customEditor']=c.astr(); pf['fallback']=c.astr()
        pf['dependencies']=[(c.astr(), c.astr()) for _ in range(c.i32())]
        pf['customEditorsRP']=[(c.astr(), c.astr()) for _ in range(c.i32())]
        pf['disableNoSubshadersMessage']=bool(c.u8()); c.align(4)
        sh['parsedForm']=pf
        c.align(4)
        sh['platformsPos']=c.tell(); sh['platforms']=c.u32arr()
        sh['offsetsPos']=c.tell(); sh['offsets_raw']=[c.u32arr() for _ in range(c.i32())]
        sh['clenPos']=c.tell(); sh['clens_raw']=[c.u32arr() for _ in range(c.i32())]
        sh['dlenPos']=c.tell(); sh['dlens_raw']=[c.u32arr() for _ in range(c.i32())]
        sh['blobPos']=c.tell()
        nblob=c.i32(); sh['compressedBlob']=bytes(c.raw(nblob)); c.align(4)
        sh['stageCountsPos']=c.tell(); sh['stageCounts_raw']=[c.u32arr() for _ in range(1)] if False else None
        # stageCounts <C3d5> vector<u32>
        sh['stageCounts']=c.u32arr()
        sh['tailPos']=c.tell()
        ndep=c.i32(); sh['shaderDeps']=[c.pptr() for _ in range(ndep)]
        ntex=c.i32(); sh['nonModTextures']=[(c.astr(), c.pptr()) for _ in range(ntex)]
        sh['isBaked']=bool(c.u8()); c.align(4)
        sh['_end']=c.tell(); sh['_size']=len(self.d)
        return sh
    def parse(self):
        self.shader=self.parse_shader()

if __name__=='__main__':
    import sys, adr_parse
    path=sys.argv[1] if len(sys.argv)>1 else '/data/user/0/ai.antigem/files/usr/tmp/opencode/zipinspect/z1/FFVN ADR 7 màu/com.garena.ffvn/files/contentcache/Optional/android/gameassetbundles/shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D'
    d,info=adr_parse.load_adr_bundle(path); sf=adr_parse.parse_sf22(d)
    ok=0; errs=0; rows=[]
    for i,o in enumerate(sf['objects']):
        if o['cid']!=48: continue
        bb=d[sf['dataOff']+o['start']:sf['dataOff']+o['start']+o['size']]
        try:
            s=ShaderParser22(bb,o).shader; ok+=1
            pf=s['parsedForm']
            npass=sum(len(ss['passes']) for ss in pf['subShaders'])
            rows.append((i,pf['name'],o['size'],s['_end'],npass,s['platforms'],s['offsets_raw'],s['clens_raw'],s['dlens_raw'],len(s['compressedBlob']),s['stageCounts']))
        except Exception as e:
            errs+=1
            if errs<=8: print('ERR',i,o['size'],type(e).__name__,e,'head',bb[:24])
    print('ok',ok,'errs',errs)
    for r in rows[:6]: print(r)
    mism=[r for r in rows if r[2]!=r[3]]
    print('size mismatches', len(mism))
    for r in mism[:10]: print('MISM',r[:6])
