using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Threading;

public static class DvgGlobalShortcut
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Message
    {
        public IntPtr Window;
        public uint Id;
        public UIntPtr WParam;
        public IntPtr LParam;
        public uint Time;
        public int X, Y;
        public uint Private;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")]
    private static extern bool UnregisterHotKey(IntPtr window, int id);
    [DllImport("user32.dll")]
    private static extern bool PeekMessage(out Message message, IntPtr window, uint first, uint last, uint remove);
    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int key);

    public static void Run()
    {
        const int F9 = 0x78;
        const int CtrlShiftNoRepeat = 0x4006;
        const uint HotKey = 0x0312;
        Message message;
        // Force creation of the thread's message queue before registering.
        PeekMessage(out message, IntPtr.Zero, HotKey, HotKey, 0);
        if (!RegisterHotKey(IntPtr.Zero, 1, CtrlShiftNoRepeat, F9))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not register Ctrl+Shift+F9. It may already be assigned.");
        try {
            Console.WriteLine("READY");
            bool held = false;
            while (true) {
                if (PeekMessage(out message, IntPtr.Zero, HotKey, HotKey, 1)) {
                    if (held) Console.WriteLine("UP");
                    Console.WriteLine("DOWN");
                    held = true;
                }
                if (held && (GetAsyncKeyState(F9) & 0x8000) == 0) {
                    held = false;
                    Console.WriteLine("UP");
                }
                Thread.Sleep(12);
            }
        } finally { UnregisterHotKey(IntPtr.Zero, 1); }
    }
}
