import struct, ufs, json, sys, hashlib

def load_adr_bundle(path):
    b=open(path,'rb').read()
    nb=struct.unpack_from('>i',b,80)[0]
    blocks=[struct.unpack_from('>IIH',b,84+10*i) for i in range(nb)]
    o=84+10*nb; nn=struct.unpack_from('>i',b,o)[0]; o+=4
    off,sz,fl=struct.unpack_from('>qqI',b,o); o+=20; e=b.index(b'\0',o); pathname=b[o:e].decode(); o=e+1; ds=(o+15)&~15
    pos=ds; chunks=[]
    for us,cs,fl in blocks:
        raw=b[pos:pos+cs]; pos+=cs; chunks.append(ufs.lz4_decompress(raw,us))
    d=b''.join(chunks)
    return d, dict(nb=nb, blocks=blocks, data_start=ds, name=pathname, raw=b)

def parse_sf22(d):
    assert d[48:59]==b'2018.4.12f1'
    mf=struct.unpack_from('>Q',d,16)[0] # 87152? check
    # from layout: metadata size at 16..23, file size at 24..31, data offset at 32..39
    metaSize,fileSize,dataOff=struct.unpack_from('>QQQ',d,16)
    c=ufs.Cur(d,48)
    e=d.index(b'\0',c.p); uv=d[c.p:e].decode(); c.p=e+1
    plat=c.i32(); ett=c.u8(); tc=c.i32()
    types=[]
    for ti in range(tc):
        cid=c.i32(); stripped=c.u8(); sti=c.i16()
        if cid==114: c.raw(16)
        oldhash=c.raw(16); nodeCount=c.i32(); strSize=c.i32()
        nodesStart=c.p; c.p+=nodeCount*32
        strStart=c.p; sb=d[c.p:c.p+strSize]; c.p+=strSize
        c.p += 4
        types.append(dict(cid=cid,stripped=stripped,sti=sti,hash=oldhash,nodes=nodesStart,nodeCount=nodeCount,strStart=strStart,strSize=strSize,sb=sb))
    oc=c.i32()
    c.align(4)
    objs=[]
    for _ in range(oc):
        pid=c.i64(); bs=c.i64(); bsz=c.i32(); tid=c.i32()
        objs.append(dict(pathID=pid,start=bs,size=bsz,typeID=tid,cid=types[tid]['cid']))
    return dict(metaSize=metaSize,fileSize=fileSize,dataOff=dataOff,uv=uv,plat=plat,types=types,objects=objs,objtable_end=c.tell())

def shader_obj_bytes(d,sf,idx,dataOff=None):
    o=sf['objects'][idx]
    if dataOff is None: dataOff=sf['dataOff']
    return d[dataOff+o['start']:dataOff+o['start']+o['size']]

if __name__=='__main__':
    path=sys.argv[1] if len(sys.argv)>1 else '/data/user/0/ai.antigem/files/usr/tmp/opencode/zipinspect/z1/FFVN ADR 7 màu/com.garena.ffvn/files/contentcache/Optional/android/gameassetbundles/shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D'
    d,info=load_adr_bundle(path)
    sf=parse_sf22(d)
    print('meta',sf['metaSize'],sf['fileSize'],sf['dataOff'],'uv',sf['uv'],'plat',sf['plat'])
    print('types',[(t['cid'],t['nodeCount'],t['strSize']) for t in sf['types']],'objs',len(sf['objects']),'objtable_end',sf['objtable_end'])
    from collections import Counter
    print(Counter(o['cid'] for o in sf['objects']))
    print('remaining meta bytes from table end to dataOff:', d[sf['objtable_end']:sf['dataOff']][:80].hex(' '))
    # list
    ok=0; errs=0; rows=[]
    for i,o in enumerate(sf['objects']):
        if o['cid']!=48: continue
        bb=d[sf['dataOff']+o['start']:sf['dataOff']+o['start']+o['size']]
        try:
            sp=ufs.ShaderParser(bb,o); s=sp.shader; ok+=1
            pf=s['parsedForm']
            rows.append((i,o['pathID'],pf['name'],o['size'],s['_end'],s['platforms'],s['offsets'],s['compressedLengths'],s['decompressedLengths'],s['blobSize'],s['tailPos'],s['_size']))
        except Exception as e:
            errs+=1
            if errs<=5: print('ERR',i,o['size'],type(e).__name__,e,'head',bb[:80].hex(' '))
    print('parsed ok',ok,'errs',errs)
    for r in rows[:8]: print(r)
    print('...')
    for r in rows[-4:]: print(r)
