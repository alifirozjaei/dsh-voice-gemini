"""Register one configurable global shortcut through the desktop portal."""

import sys
import uuid

from gi.repository import Gio, GLib

DESTINATION = 'org.freedesktop.portal.Desktop'
ROOT = '/org/freedesktop/portal/desktop'
INTERFACE = 'org.freedesktop.portal.GlobalShortcuts'
IDENTIFIER = 'dvg-record'


def request(bus, method, signature, args, options):
    token = 'voice_' + uuid.uuid4().hex
    sender = bus.get_unique_name()[1:].replace('.', '_')
    path = f'{ROOT}/request/{sender}/{token}'
    result = []
    loop = GLib.MainLoop()

    def response(_bus, _name, _path, _interface, _member, parameters):
        result.extend(parameters.unpack())
        loop.quit()

    subscription = bus.signal_subscribe(
        DESTINATION, 'org.freedesktop.portal.Request', 'Response',
        path, None, Gio.DBusSignalFlags.NONE, response)
    deadline = GLib.timeout_add_seconds(55, lambda: (loop.quit(), True)[1])
    try:
        options = {**options, 'handle_token': GLib.Variant('s', token)}
        bus.call_sync(DESTINATION, ROOT, INTERFACE, method,
                      GLib.Variant(signature, (*args, options)),
                      GLib.VariantType.new('(o)'), Gio.DBusCallFlags.NONE, 5000, None)
        if not result:
            loop.run()
        if not result or result[0] != 0:
            raise RuntimeError('The desktop did not grant the global voice shortcut.')
        return result[1]
    finally:
        GLib.source_remove(deadline)
        bus.signal_unsubscribe(subscription)


def main():
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    session = request(bus, 'CreateSession', '(a{sv})', (), {
        'session_handle_token': GLib.Variant('s', 'voice_' + uuid.uuid4().hex),
    })['session_handle']
    loop = GLib.MainLoop()

    def shortcut(_bus, _name, _path, _interface, member, parameters):
        handle, identifier, _, _ = parameters.unpack()
        if handle == session and identifier == IDENTIFIER:
            print('DOWN' if member == 'Activated' else 'UP', flush=True)

    def closed(*_args):
        loop.quit()

    try:
        choices = [(IDENTIFIER, {
            'description': GLib.Variant('s', 'Record voice in DeepSeek Harness'),
            'preferred_trigger': GLib.Variant('s', 'CTRL+SHIFT+F9'),
        })]
        result = request(bus, 'BindShortcuts', '(oa(sa{sv})sa{sv})', (session, choices, ''), {})
        if not any(identifier == IDENTIFIER for identifier, _ in result.get('shortcuts', [])):
            raise RuntimeError('The desktop left the global voice shortcut unbound.')
        for name in ('Activated', 'Deactivated'):
            bus.signal_subscribe(DESTINATION, INTERFACE, name, ROOT, None,
                                 Gio.DBusSignalFlags.NONE, shortcut)
        bus.signal_subscribe(DESTINATION, 'org.freedesktop.portal.Session', 'Closed',
                             session, None, Gio.DBusSignalFlags.NONE, closed)
        print('READY', flush=True)
        loop.run()
    finally:
        bus.call_sync(DESTINATION, session, 'org.freedesktop.portal.Session', 'Close',
                      None, None, Gio.DBusCallFlags.NONE, 1000, None)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'Could not start the Linux desktop shortcut: {error}', file=sys.stderr)
        sys.exit(1)
