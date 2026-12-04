#!/bin/sh
set -eu
cd "$(dirname "$0")"
xcrun clang -O2 -Wall -Wextra -Werror -fobjc-arc -mmacosx-version-min=14.4 \
  -arch arm64 -arch x86_64 -framework Foundation -framework CoreAudio -framework Carbon \
  -Wl,-sectcreate,__TEXT,__info_plist,Info.plist capture.m shortcut.m -o dvg-system-audio
codesign --force --sign - --identifier io.github.alifirozjaei.dsh-voice-gemini.audio dvg-system-audio
