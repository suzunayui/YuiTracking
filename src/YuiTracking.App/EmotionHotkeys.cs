using System.Collections.Concurrent;
using System.Runtime.InteropServices;
namespace YuiTracking;

// System-wide keys on their own thread. Windows delivers a registered key only here, so the
// application in front never sees it, and tells us when another application already owns it.
// Everyday keys such as a plain 1 are watched through raw input instead and still arrive there.
internal sealed class EmotionHotkeys : IDisposable
{
    private const uint InputMessage = 0x00FF, HotKeyMessage = 0x0312, WorkMessage = 0x8001, QuitMessage = 0x0012, NoRepeat = 0x4000;
    private readonly ConcurrentQueue<Action> work = new();
    private readonly Thread thread;
    private readonly uint threadId;
    private readonly List<string> registered = new();
    private readonly List<(string Name, EmotionKey Key)> watched = new();
    private readonly KeyPresses presses = new();
    private readonly bool watchAll;
    private nint inputWindow;

    [StructLayout(LayoutKind.Sequential)]
    private struct Message { public nint Window; public uint Id; public nint WParam, LParam; public uint Time; public int X, Y; }
    [DllImport("user32.dll")] private static extern int GetMessageW(out Message message, nint window, uint first, uint last);
    [DllImport("user32.dll")] private static extern bool PeekMessageW(out Message message, nint window, uint first, uint last, uint remove);
    [DllImport("user32.dll")] private static extern bool PostThreadMessageW(uint thread, uint message, nint wParam, nint lParam);
    [DllImport("user32.dll")] private static extern bool RegisterHotKey(nint window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] private static extern bool UnregisterHotKey(nint window, int id);
    [StructLayout(LayoutKind.Sequential)]
    private struct RawDevice { public ushort Page, Usage; public uint Flags; public nint Window; }
    [StructLayout(LayoutKind.Sequential)]
    private struct RawKeyboard { public uint Type, Size; public nint Device, WParam; public ushort ScanCode, Flags, Reserved, VirtualKey; public uint Message, Extra; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern nint CreateWindowExW(uint extended, string type, string? name, uint style, int x, int y, int width, int height, nint parent, nint menu, nint instance, nint parameter);
    [DllImport("user32.dll")] private static extern bool DestroyWindow(nint window);
    [DllImport("user32.dll")] private static extern nint DispatchMessageW(in Message message);
    [DllImport("user32.dll")] private static extern bool RegisterRawInputDevices(in RawDevice device, uint count, uint size);
    [DllImport("user32.dll")] private static extern uint GetRawInputData(nint input, uint command, out RawKeyboard data, ref uint size, uint headerSize);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();

    // pressed is called on the hotkey thread, with true for a key other applications also receive.
    // watchAll lets tests watch rare keys instead of everyday ones.
    internal EmotionHotkeys(Action<string, bool> pressed, bool watchAll = false)
    {
        this.watchAll = watchAll;
        using var ready = new ManualResetEventSlim();
        uint id = 0;
        thread = new Thread(() =>
        {
            id = GetCurrentThreadId();
            PeekMessageW(out _, 0, 0, 0, 0); // Creates the queue before anyone posts to it.
            ready.Set();
            while (GetMessageW(out var message, 0, 0, 0) > 0)
            {
                if (message.Id == WorkMessage) while (work.TryDequeue(out var action)) action();
                else if (message.Id == HotKeyMessage && message.WParam >= 0 && message.WParam < registered.Count) pressed(registered[(int)message.WParam], false);
                else
                {
                    if (message.Id == InputMessage && ReadPress(message.LParam) is string name) pressed(name, true);
                    DispatchMessageW(message);
                }
            }
            Clear();
        }) { IsBackground = true, Name = "YuiTracking emotion keys" };
        thread.Start();
        ready.Wait();
        threadId = id;
    }

    private void Clear()
    {
        for (var i = 0; i < registered.Count; i++) UnregisterHotKey(0, i);
        registered.Clear();
        watched.Clear();
        if (inputWindow == 0) return;
        RegisterRawInputDevices(new RawDevice { Page = 1, Usage = 6, Flags = 1 /* remove */ }, 1, (uint)Marshal.SizeOf<RawDevice>());
        DestroyWindow(inputWindow);
        inputWindow = 0;
    }

    private static bool Down(int key) => (GetAsyncKeyState(key) & 0x8000) != 0;

    private void StartWatching()
    {
        // Number pad digits without NumLock, in the order 0 to 9.
        int[] navigation = { 0x2D, 0x23, 0x28, 0x22, 0x25, 0x0C, 0x27, 0x24, 0x26, 0x21 };
        presses.Reset(watched.Select(item => item.Key.Key).Where(key => Down(key) || key is >= 0x60 and <= 0x69 && Down(navigation[key - 0x60])), Environment.TickCount64);
        inputWindow = CreateWindowExW(0, "STATIC", null, 0, 0, 0, 0, 0, -3 /* message-only */, 0, 0, 0);
        // Input arrives whichever application is in front.
        if (inputWindow == 0 || !RegisterRawInputDevices(new RawDevice { Page = 1, Usage = 6, Flags = 0x100, Window = inputWindow }, 1, (uint)Marshal.SizeOf<RawDevice>()))
            throw new InvalidOperationException("Raw keyboard input is unavailable.");
    }

    // The emotion whose key was just pressed. Nothing else about the keyboard is kept.
    private string? ReadPress(nint input)
    {
        var size = (uint)Marshal.SizeOf<RawKeyboard>();
        if (GetRawInputData(input, 0x10000003, out var data, ref size, 8 + 2 * (uint)IntPtr.Size) == uint.MaxValue || data.Type != 1 || data.VirtualKey == 0xFF) return null;
        var key = EmotionKey.FromPhysical(data.VirtualKey, data.ScanCode, (data.Flags & 2) != 0);
        if (!watched.Any(item => item.Key.Key == key) || !presses.Update(key, (data.Flags & 1) == 0, Environment.TickCount64)) return null;
        if (Down(0x5B) || Down(0x5C)) return null; // Windows+1 opens an application.
        var modifiers = (Down(0x11) ? EmotionKey.Control : 0) | (Down(0x12) ? EmotionKey.Alt : 0) | (Down(0x10) ? EmotionKey.Shift : 0);
        return watched.FirstOrDefault(item => item.Key == new EmotionKey(modifiers, key)).Name;
    }

    // Replaces every key. Returns the emotions whose key another application already uses.
    internal IReadOnlyList<string> Set(IEnumerable<(string Name, EmotionKey Key)> keys)
    {
        var wanted = keys.ToList();
        var done = new TaskCompletionSource<IReadOnlyList<string>>(TaskCreationOptions.RunContinuationsAsynchronously);
        work.Enqueue(() =>
        {
            try
            {
                Clear();
                var taken = new List<string>();
                foreach (var (name, key) in wanted)
                {
                    if (watchAll || key.IsWatched) watched.Add((name, key));
                    else if (RegisterHotKey(0, registered.Count, (uint)key.Modifiers | NoRepeat, (uint)key.Key)) registered.Add(name);
                    else taken.Add(name);
                }
                if (watched.Count > 0) StartWatching();
                done.SetResult(taken);
            }
            catch (Exception ex) { done.SetException(ex); }
        });
        PostThreadMessageW(threadId, WorkMessage, 0, 0);
        return done.Task.Wait(2000) ? done.Task.Result : throw new TimeoutException("Emotion keys did not respond.");
    }

    public void Dispose()
    {
        PostThreadMessageW(threadId, QuitMessage, 0, 0);
        thread.Join();
    }
}
