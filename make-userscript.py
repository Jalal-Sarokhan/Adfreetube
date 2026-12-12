"""Erzeugt adfreetube.user.js (+ .meta.js für Auto-Updates) aus app.js.
Nach jeder Änderung an app.js ausführen:  python make-userscript.py   (VERSION erhöhen)"""
VERSION = '1.0.0'
BASE = 'https://jalal-sarokhan.github.io/Adfreetube/'
meta = f"""// ==UserScript==
// @name         AdFreeTube
// @namespace    {BASE}
// @version      {VERSION}
// @description  YouTube ohne Werbung: Werbung wird sofort übersprungen und ausgeblendet.
// @match        https://*.youtube.com/*
// @exclude-match https://music.youtube.com/*
// @run-at       document-start
// @inject-into  content
// @noframes
// @grant        none
// @updateURL    {BASE}adfreetube.meta.js
// @downloadURL  {BASE}adfreetube.user.js
// ==/UserScript==
"""
code = open('app.js', encoding='utf-8').read()
open('adfreetube.meta.js', 'w', encoding='utf-8', newline='\n').write(meta)
open('adfreetube.user.js', 'w', encoding='utf-8', newline='\n').write(meta + '\n' + code)
print('ok', VERSION)
