# -*- coding: utf-8 -*-
"""資料檔品質檢查：JSON 合法性、非預期字元、圖檔存在、欄位完整"""
import json, glob, os, re, sys
ROOT='/home/claude/moex-construction-law'
OK_LATIN=set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,;:()[]{}%/\\-_+=<>&'\"*#@~^|!?$")
problems=[]
for f in sorted(glob.glob(f'{ROOT}/data/**/*.json', recursive=True)):
    rel=os.path.relpath(f,ROOT)
    try: d=json.load(open(f,encoding='utf-8'))
    except Exception as e: problems.append((rel,'JSON 解析失敗',str(e))); continue
    if rel.endswith('catalog.json'): continue
    s=open(f,encoding='utf-8').read()
    for ch in set(s):
        o=ord(ch)
        if o<128 and ch not in OK_LATIN and ch not in '\n\t': problems.append((rel,'ASCII 異常字元',repr(ch)))
        elif 0x80<=o<0x2000 and ch not in '°±×÷²³¹·ȳx̄ʹ′″αβγδεζηθικλμνξπρστυφχψωΑΒΓΔΕΖΗΘΙΚΛΜΝΞΠΡΣΤΥΦΧΨΩ√∑∫≒≦≧≤≥≠∞ΔΩμ': problems.append((rel,'拉丁或其他異常字元',ch))
        elif 0xac00<=o<=0xd7a3 or 0x3040<=o<=0x30ff: problems.append((rel,'日韓文字',ch))
    for q in d.get('questions',[]):
        req=('id','question_no','points','mode','question')
        if q.get('mode')!='mcq': req=req+('reference_answer',)
        for k in req:
            if not q.get(k): problems.append((rel,f'{q.get("id","?")} 缺欄位',k))
        if q.get('mode')=='mcq':
            o=q.get('options') or {}
            if sorted(o.keys())!=['A','B','C','D']: problems.append((rel,f'{q["id"]} 選項不是 ABCD',str(sorted(o.keys()))))
            if q.get('answer') not in o: problems.append((rel,f'{q["id"]} 答案不在選項中',str(q.get('answer'))))
            if not q.get('explanation'): problems.append((rel,f'{q["id"]} 缺解析',''))
            for k2 in ('partial_correct',):
                for c in q.get(k2,[]):
                    if c not in o: problems.append((rel,f'{q["id"]} {k2} 不在選項中',c))
        for i,t in enumerate(q.get('answer_tables') or []):
            if not isinstance(t,dict): problems.append((rel,f'{q["id"]} 表格 {i} 不是物件','')); continue
            rows=t.get('rows')
            if not rows: problems.append((rel,f'{q["id"]} 表格 {i} 無資料列',''))
            head=t.get('head') or []
            for j,r in enumerate(rows or []):
                if not isinstance(r,list): problems.append((rel,f'{q["id"]} 表格 {i} 第 {j} 列不是陣列','')); continue
                if head and len(r)!=len(head):
                    problems.append((rel,f'{q["id"]} 表格 {i} 第 {j} 列欄數不符',f'{len(r)} vs {len(head)}'))
        for key in ('question_image','answer_image'):
            if q.get(key) and not os.path.exists(f'{ROOT}/{q[key]}'):
                problems.append((rel,f'{q["id"]} 圖檔不存在',q[key]))
        if q.get('mode')=='essay':
            if not q.get('scoring_keywords'): problems.append((rel,f'{q["id"]} 缺評分關鍵詞',''))
            else:
                for kw in q['scoring_keywords']:
                    if kw.get('min',0)>len(kw.get('groups',[])):
                        problems.append((rel,f'{q["id"]} min 大於群組數',kw['label']))
if problems:
    for p in problems: print('  ！', ' | '.join(p))
    print(f'共 {len(problems)} 項問題')
else:
    n=sum(len(json.load(open(f,encoding='utf-8')).get('questions',[])) for f in glob.glob(f'{ROOT}/data/*/*.json'))
    print(f'檢查通過，目前題庫共 {n} 題')
