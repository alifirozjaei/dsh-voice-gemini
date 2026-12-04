using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

public static class DvgWasapiCapture
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class DeviceEnumerator {}

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDeviceEnumerator
    {
        void EnumAudioEndpoints(int flow, uint mask, out IntPtr devices);
        void GetDefaultAudioEndpoint(int flow, int role, out IDevice endpoint);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDevice
    {
        void Activate(ref Guid id, uint context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioClient
    {
        void Initialize(int mode, uint flags, long duration, long periodicity, IntPtr format, IntPtr session);
        void GetBufferSize(out uint frames);
        void GetStreamLatency(out long latency);
        void GetCurrentPadding(out uint frames);
        void IsFormatSupported(int mode, IntPtr format, out IntPtr closest);
        void GetMixFormat(out IntPtr format);
        void GetDevicePeriod(out long normal, out long minimum);
        void Start();
        void Stop();
        void Reset();
        void SetEventHandle(IntPtr handle);
        void GetService(ref Guid id, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ICaptureClient
    {
        void GetBuffer(out IntPtr data, out int frames, out uint flags, out ulong position, out ulong timestamp);
        void ReleaseBuffer(int frames);
        void GetNextPacketSize(out uint frames);
    }

    private static void Release(object value)
    {
        if (value != null) Marshal.ReleaseComObject(value);
    }

    public static void Run()
    {
        IDeviceEnumerator enumerator = null;
        IDevice device = null;
        IAudioClient audio = null;
        ICaptureClient capture = null;
        IntPtr format = IntPtr.Zero;
        bool started = false;
        try {
            enumerator = (IDeviceEnumerator)new DeviceEnumerator();
            enumerator.GetDefaultAudioEndpoint(0, 1, out device); // eRender, eMultimedia
            Guid id = typeof(IAudioClient).GUID;
            object service;
            device.Activate(ref id, 23, IntPtr.Zero, out service); // CLSCTX_ALL
            audio = (IAudioClient)service;
            audio.GetMixFormat(out format);
            int kind = (ushort)Marshal.ReadInt16(format, 0);
            int channels = (ushort)Marshal.ReadInt16(format, 2);
            int rate = Marshal.ReadInt32(format, 4);
            int stride = (ushort)Marshal.ReadInt16(format, 12);
            int bits = (ushort)Marshal.ReadInt16(format, 14);
            if (kind == 0xfffe) {
                Guid subtype = (Guid)Marshal.PtrToStructure(IntPtr.Add(format, 24), typeof(Guid));
                if (subtype == new Guid("00000003-0000-0010-8000-00aa00389b71")) kind = 3;
                if (subtype == new Guid("00000001-0000-0010-8000-00aa00389b71")) kind = 1;
            }
            if (channels < 1 || rate < 16000 || stride != channels * (bits / 8) ||
                !(kind == 3 && bits == 32 || kind == 1 && (bits == 16 || bits == 24 || bits == 32)))
                throw new InvalidOperationException("The default Windows output mix format is unsupported.");

            audio.Initialize(0, 0x00020000, 2000000, 0, format, IntPtr.Zero); // shared loopback
            id = typeof(ICaptureClient).GUID;
            audio.GetService(ref id, out service);
            capture = (ICaptureClient)service;
            audio.Start();
            started = true;
            Console.Error.WriteLine("READY");

            using (Stream output = Console.OpenStandardOutput()) {
                Capture(capture, output, channels, rate, stride, bits, kind == 3);
            }
        } finally {
            try { if (started) audio.Stop(); } finally {
                Release(capture);
                Release(audio);
                Release(device);
                Release(enumerator);
                if (format != IntPtr.Zero) Marshal.FreeCoTaskMem(format);
            }
        }
    }

    private static void Capture(ICaptureClient capture, Stream output, int channels, int rate,
                                int stride, int bits, bool floating)
    {
        int phase = 0, count = 0;
        double sum = 0;
        byte[] source = new byte[0], pcm = new byte[0];
        byte[] silence = new byte[3200];
        Stopwatch idle = Stopwatch.StartNew();
        while (true) {
            uint available;
            capture.GetNextPacketSize(out available);
            if (available == 0) {
                if (idle.ElapsedMilliseconds >= 100) {
                    output.Write(silence, 0, silence.Length);
                    output.Flush();
                    idle.Restart();
                }
                Thread.Sleep(10);
                continue;
            }

            IntPtr data;
            int frames;
            uint flags;
            ulong position, timestamp;
            capture.GetBuffer(out data, out frames, out flags, out position, out timestamp);
            int used = 0;
            try {
                bool quiet = (flags & 2) != 0;
                int bytes = checked(frames * stride);
                if (!quiet) {
                    if (source.Length < bytes) source = new byte[bytes];
                    Marshal.Copy(data, source, 0, bytes);
                }
                int capacity = checked(2 * (frames + 1));
                if (pcm.Length < capacity) pcm = new byte[capacity];
                for (int frame = 0; frame < frames; frame++) {
                    double mono = 0;
                    if (!quiet) {
                        for (int channel = 0; channel < channels; channel++)
                            mono += ReadSample(source, frame * stride + channel * (bits / 8), bits, floating);
                    }
                    sum += mono / channels;
                    count++;
                    phase += 16000;
                    if (phase < rate) continue;
                    phase -= rate;
                    short sample = (short)Math.Round(Math.Min(1, Math.Max(-1, sum / count)) * 32767);
                    pcm[used++] = (byte)sample;
                    pcm[used++] = (byte)(sample >> 8);
                    count = 0;
                    sum = 0;
                }
            } finally { capture.ReleaseBuffer(frames); }
            output.Write(pcm, 0, used);
            output.Flush();
            idle.Restart();
        }
    }

    private static double ReadSample(byte[] data, int index, int bits, bool floating)
    {
        if (floating) {
            float sample = BitConverter.ToSingle(data, index);
            return Single.IsNaN(sample) || Single.IsInfinity(sample) ? 0 : sample;
        }
        if (bits == 16) return BitConverter.ToInt16(data, index) / 32768.0;
        if (bits == 32) return BitConverter.ToInt32(data, index) / 2147483648.0;
        int packed = data[index] << 8 | data[index + 1] << 16 | data[index + 2] << 24;
        return packed / 2147483648.0;
    }
}
