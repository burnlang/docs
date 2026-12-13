#!/usr/bin/env python3
"""Builds content/guides/<name>.mdx from guides/<name>.mdx.in, running every program and command the guide shows
and putting their real output in the page. A guide that fails to build means a sample no longer works.

Usage:
  python3 guides/build.py [names...]     every guide, or only the ones named (e.g. `cli-tool errors`)

It runs `burn` and `ash` from PATH (use the release the site documents) in a fresh folder per guide, with HOME
pointed at a folder of its own. Some guides need more: cli-tool, packages and testing need git; calling-c needs cc;
native-builds needs aarch64-linux-gnu-gcc, qemu-aarch64 and x86_64-w64-mingw32-gcc, and clones the Burn repository;
http and async make requests to api.github.com, and http starts a small Python server.

A template is Markdown with directives on their own lines:

  @@file <path> [play] [hide]   ... @@end   write the file and show it as a code block; `play` adds an
                                          "Open in the playground" link, `hide` shows nothing
  @@replace <path> <first line>  ... @@end  replace the declaration that starts with that line (up to the next
                                          `}` or `})` at the start of a line) and show the new one
  @@append <path>  ... @@end              add the text to the end of the file (after a blank line) and show it
  @@playlink <path> <link text>           a link that opens the whole file in the playground
  @@run <command>                         run it (must succeed); show the command and its output
  @@fail <command>                        run it (must fail); show the command and its output
  @@quiet <command>                       run it (must succeed); show only the command
  @@hidden <command>                      run it (must succeed); show nothing
  @@output <command>                      run it (must succeed); show only its output
  @@debug <cmd> ; <cmd> ... :: <args>     run `burn debug <args>` with those commands on standard input, and show
                                          the session as it looks in a terminal, each command after its prompt
  @@cd <dir>                              run what follows in that folder, relative to the guide's work folder

The programs shown with `play` or `@@playlink` are listed in <work>/plays.txt, copied as they are at that point of
the guide, so they can be run in the playground's compiler to compare.
"""
import base64, os, re, shutil, subprocess, sys, tempfile, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), 'content', 'guides')
PATH = os.environ['PATH']
WORK = tempfile.mkdtemp(prefix='burn-guides-')
LANG = {'.bn': 'burn', '.c': 'c', '.toml': 'toml', '.json': 'json', '.csv': 'text', '.txt': 'text', '.sh': 'sh', '.yml': 'yaml', '.py': 'python', '.h': 'c'}
plays = []


HOMEDIR = ''


def run(cmd, cwd, want_ok):
    env = dict(os.environ, GIT_AUTHOR_DATE='2026-12-01T10:00:00Z', GIT_COMMITTER_DATE='2026-12-01T10:00:00Z', PATH=os.path.join(HOMEDIR, '.burn', 'bin') + ':' + PATH, HOME=HOMEDIR, NO_COLOR='1', TERM='dumb')
    os.makedirs(env['HOME'], exist_ok=True)
    r = subprocess.run(['bash', '-c', cmd], cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600)
    out = r.stdout.decode()
    if want_ok and r.returncode != 0:
        sys.exit(f'FAILED ({r.returncode}): {cmd}\n{out}')
    if not want_ok and r.returncode == 0:
        sys.exit(f'expected a failure: {cmd}\n{out}')
    return out


def snapshot(name, full):
    """Copies a program shown with `play` as it is at this point of the guide, for verify.mts."""
    d = os.path.join(WORK, name, 'plays')
    os.makedirs(d, exist_ok=True)
    dest = os.path.join(d, f'{len(os.listdir(d)) + 1:02d}-{os.path.basename(full)}')
    shutil.copy(full, dest)
    return dest


def block(lang, text, extra=''):
    text = text.rstrip('\n')
    return f'```{lang}{(" " + extra) if extra else ""}\n{text}\n```\n'


def build(name):
    src = open(os.path.join(HERE, name + '.mdx.in')).read().split('\n')
    work = os.path.join(WORK, name, 'work')
    os.makedirs(work)
    global HOMEDIR
    HOMEDIR = os.path.join(WORK, name, 'home')
    os.makedirs(HOMEDIR, exist_ok=True)
    open(os.path.join(HOMEDIR, '.gitconfig'), 'w').write('[user]\n\tname = You\n\temail = you@example.com\n[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n')
    out = []
    cwd = work
    i = 0
    while i < len(src):
        line = src[i]
        if line.startswith('@@file '):
            parts = line.split()[1:]
            path = parts[0]
            body = []
            i += 1
            while src[i] != '@@end':
                body.append(src[i])
                i += 1
            text = '\n'.join(body) + '\n'
            full = os.path.join(cwd, path)
            os.makedirs(os.path.dirname(full), exist_ok=True)
            open(full, 'w').write(text)
            if 'play' in parts:
                plays.append(snapshot(name, full))
            if 'hide' not in parts:
                lang = LANG.get(os.path.splitext(path)[1], 'text')
                out.append(block(lang, text, 'play' if 'play' in parts else ''))
        elif line.startswith('@@replace '):
            _, path, first = line.split(' ', 2)
            body = []
            i += 1
            while src[i] != '@@end':
                body.append(src[i])
                i += 1
            full = os.path.join(cwd, path)
            old = open(full).read().split('\n')
            start = next(k for k, l in enumerate(old) if l.startswith(first))
            end = next(k for k in range(start, len(old)) if old[k] in ('}', '})'))
            old[start:end + 1] = body
            open(full, 'w').write('\n'.join(old))
            out.append(block(LANG.get(os.path.splitext(path)[1], 'text'), '\n'.join(body) + '\n'))
        elif line.startswith('@@append '):
            path = line.split()[1]
            body = []
            i += 1
            while src[i] != '@@end':
                body.append(src[i])
                i += 1
            full = os.path.join(cwd, path)
            os.makedirs(os.path.dirname(full), exist_ok=True)
            old = open(full).read() if os.path.exists(full) else ''
            text = '\n'.join(body) + '\n'
            open(full, 'w').write((old.rstrip('\n') + '\n\n' if old else '') + text)
            out.append(block(LANG.get(os.path.splitext(path)[1], 'text'), text))
        elif line.startswith('@@playlink '):
            _, path, label = line.split(' ', 2)
            full = os.path.join(cwd, path)
            plays.append(snapshot(name, full))
            c = zlib.compressobj(9, zlib.DEFLATED, -15)
            data = c.compress(open(full, 'rb').read()) + c.flush()
            code = base64.urlsafe_b64encode(data).decode().rstrip('=')
            out.append(f'[{label}](/playground#code={code})\n')
        elif line.startswith('@@debug '):
            cmds, args = line.split(' ', 1)[1].split(' :: ')
            cmds = [c.strip() for c in cmds.split(' ; ')]
            stdin = ''.join(c + '\\n' for c in cmds)
            res = run(f"printf '{stdin}' | burn debug {args}", cwd, True)
            parts = res.split('(debug) ')
            text = parts[0]
            for k, part in enumerate(parts[1:]):
                text += '(debug) ' + (cmds[k] if k < len(cmds) else '') + '\n' + part
            text = text.replace('\n\n(debug)', '\n(debug)')
            out.append(block('text', f'$ burn debug {args}\n' + text))
        elif line.startswith('@@cd '):
            cwd = os.path.join(work, line.split(' ', 1)[1])
            i += 1
            continue
        elif line.startswith('@@run ') or line.startswith('@@fail '):
            cmd = line.split(' ', 1)[1]
            res = run(cmd, cwd, line.startswith('@@run '))
            out.append(block('sh', cmd))
            out.append('\n')
            out.append(block('text', res))
        elif line.startswith('@@quiet '):
            cmd = line.split(' ', 1)[1]
            run(cmd, cwd, True)
            out.append(block('sh', cmd))
        elif line.startswith('@@hidden '):
            run(line.split(' ', 1)[1], cwd, True)
            i += 1
            continue
        elif line.startswith('@@output '):
            res = run(line.split(' ', 1)[1], cwd, True)
            out.append(block('text', res))
        else:
            out.append(line + '\n')
        i += 1
    text = ''.join(out)
    text = re.sub(r'\n{3,}', '\n\n', text)
    if WORK in text:
        sys.exit(f'{name}: the work folder leaked into the guide')
    open(os.path.join(OUT, name + '.mdx'), 'w').write(text)
    print('built', name)


names = sys.argv[1:] or sorted(f[:-len('.mdx.in')] for f in os.listdir(HERE) if f.endswith('.mdx.in'))
for n in names:
    build(n)
open(os.path.join(WORK, 'plays.txt'), 'w').write('\n'.join(plays) + '\n')
print(f'programs for the playground: {WORK}/plays.txt')
