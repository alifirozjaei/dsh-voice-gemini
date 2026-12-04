#import <Carbon/Carbon.h>
#include <stdio.h>
#include "shortcut.h"

static OSStatus handleShortcut(EventHandlerCallRef handler, EventRef event, void *client) {
    (void)handler; (void)client;
    UInt32 kind = GetEventKind(event);
    if (kind != kEventHotKeyPressed && kind != kEventHotKeyReleased) return eventNotHandledErr;
    puts(kind == kEventHotKeyPressed ? "DOWN" : "UP");
    fflush(stdout);
    return noErr;
}

int runShortcut(void) {
    const EventTypeSpec events[] = {
        {kEventClassKeyboard, kEventHotKeyPressed},
        {kEventClassKeyboard, kEventHotKeyReleased}
    };
    EventTargetRef target = GetEventDispatcherTarget();
    EventHandlerRef handler = NULL;
    EventHotKeyRef key = NULL;
    const EventHotKeyID identity = {0x44564752, 1};
    OSStatus status = InstallEventHandler(target, handleShortcut, 2, events, NULL, &handler);
    if (status == noErr)
        status = RegisterEventHotKey(kVK_F9, controlKey | shiftKey, identity, target, 0, &key);
    if (status != noErr) {
        fprintf(stderr, "Could not register Ctrl+Shift+F9 with macOS (%d). It may already be assigned.\n", (int)status);
        if (handler) RemoveEventHandler(handler);
        return 1;
    }
    puts("READY");
    fflush(stdout);
    for (;;) {
        EventRef event = NULL;
        status = ReceiveNextEvent(0, NULL, kEventDurationForever, true, &event);
        if (status != noErr) break;
        SendEventToEventTarget(event, target);
        ReleaseEvent(event);
    }
    UnregisterEventHotKey(key);
    RemoveEventHandler(handler);
    return status == noErr ? 0 : 1;
}
