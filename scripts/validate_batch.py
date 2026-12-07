#!/usr/bin/env python3
"""Validate structural delivery requirements for a PUM content batch."""
import argparse, hashlib, json, struct, sys
from pathlib import Path

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('batch',type=Path); p.add_argument('--expected',type=int,required=True); p.add_argument('--allow-drafts',action='store_true')
    a=p.parse_args(); root=a.batch.resolve(); errors=[]; seen_ids=set(); hashes=set(); image_paths=set(); text_paths=set()
    try: posts=json.loads((root/'manifest.json').read_text(encoding='utf-8'))['posts']
    except (OSError,ValueError,KeyError,TypeError) as e: print(f'FAIL: manifest: {e}'); return 1
    if not isinstance(posts,list): print('FAIL: posts must be a list'); return 1
    if len(posts)!=a.expected: errors.append(f'Expected {a.expected} posts, found {len(posts)}')
    for i, post in enumerate(posts,1):
        if not isinstance(post,dict): errors.append(f'Item {i} not an object'); continue
        ident=str(post.get('id','')).strip()
        if not ident or ident in seen_ids: errors.append(f'Invalid or duplicate ID: {ident!r}')
        seen_ids.add(ident)
        if not str(post.get('headline','')).strip(): errors.append(f'{ident}: missing headline')
        for k in ('image','caption','sources'):
            rel=post.get(k)
            if not isinstance(rel,str) or not rel: errors.append(f'{ident}: missing {k}'); continue
            f=(root/rel).resolve()
            if not f.is_relative_to(root) or not f.is_file(): errors.append(f'{ident}: invalid/missing {k}: {rel}'); continue
            if k=='image':
                if f in image_paths: errors.append(f'{ident}: image path reused')
                image_paths.add(f)
                b=f.read_bytes()
                if f.suffix.lower()!='.png' or len(b)<33 or b[:8]!=b'\x89PNG\r\n\x1a\n' or b[12:16]!=b'IHDR': errors.append(f'{ident}: invalid PNG header'); continue
                w,h=struct.unpack('>II',b[16:24])
                if (w,h)!=(1080,1350): errors.append(f'{ident}: size {w}x{h}, expected 1080x1350')
                digest=hashlib.sha256(b).hexdigest()
                if digest in hashes: errors.append(f'{ident}: duplicate image bytes')
                hashes.add(digest)
            else:
                if f in text_paths: errors.append(f'{ident}: reused {k} file')
                text_paths.add(f)
                try:
                    if not f.read_text(encoding='utf-8').strip(): errors.append(f'{ident}: empty {k}')
                except (OSError,UnicodeError): errors.append(f'{ident}: unreadable {k}')
        if post.get('generation_method')!='independent-image-generation': errors.append(f'{ident}: independent generation not declared')
        if not a.allow_drafts:
            if post.get('brand_status')!='verified': errors.append(f'{ident}: brand verification pending')
            if post.get('visual_qa')!='passed': errors.append(f'{ident}: visual QA pending')
    actual={f.resolve() for f in (root/'images').glob('*.png') if f.is_file()}
    if actual!=image_paths: errors.append('PNG files in images/ do not match manifest')
    if errors:
        print('FAIL:\n'+'\n'.join('- '+e for e in errors)); return 1
    print(f'PASS: {len(posts)} posts; unique PNGs, dimensions, captions, sources, and declared QA. Visual and factual compliance require independent review.'); return 0
if __name__=='__main__': sys.exit(main())
