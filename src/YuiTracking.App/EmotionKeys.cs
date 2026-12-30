namespace YuiTracking;

// A key combination that shows an emotion. Written as "Ctrl+Alt+1" in the settings file.
internal readonly record struct EmotionKey(int Modifiers, int Key)
{
    // The RegisterHotKey modifier bits.
    internal const int Alt = 1, Control = 2, Shift = 4;

    internal bool IsAllowed => KeyName(Key) != null && !(IsNumberPad && (Modifiers & Shift) != 0);
    // Taking these keys away would stop typing and everyday shortcuts such as Ctrl+C in every other
    // application, so they are only watched and still arrive there. The number pad is always
    // watched: Windows can only reserve its digits while NumLock is on.
    internal bool IsWatched => IsNumberPad || IsEveryday;
    // Pressed while typing or using another application, unlike two modifiers or F13–F24.
    internal bool IsEveryday => Key is not (>= 0x7C and <= 0x87) && System.Numerics.BitOperations.PopCount((uint)Modifiers) < 2;
    // Shift turns number pad digits into arrows and so on, so that combination would never arrive.
    private bool IsNumberPad => Key is >= 0x60 and <= 0x69;

    // The key by its place on the keyboard. Without NumLock the number pad sends End, arrows and so
    // on, like the separate keys of those names, but those carry the extended flag.
    internal static int FromPhysical(int virtualKey, int scanCode, bool extended)
    {
        if (extended) return virtualKey;
        return scanCode switch
        {
            0x52 => 0x60, 0x4F => 0x61, 0x50 => 0x62, 0x51 => 0x63, 0x4B => 0x64,
            0x4C => 0x65, 0x4D => 0x66, 0x47 => 0x67, 0x48 => 0x68, 0x49 => 0x69,
            _ => virtualKey
        };
    }

    private static string? KeyName(int key) => key switch
    {
        >= 0x30 and <= 0x39 or >= 0x41 and <= 0x5A => ((char)key).ToString(),
        >= 0x60 and <= 0x69 => "Num" + (key - 0x60),
        >= 0x70 and <= 0x87 => "F" + (key - 0x6F),
        _ => null
    };

    public override string ToString() =>
        ((Modifiers & Control) != 0 ? "Ctrl+" : "") + ((Modifiers & Alt) != 0 ? "Alt+" : "") + ((Modifiers & Shift) != 0 ? "Shift+" : "") + KeyName(Key);

    internal static EmotionKey? Parse(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        int modifiers = 0, key = 0;
        foreach (var part in text.Split('+', StringSplitOptions.TrimEntries))
        {
            switch (part.ToUpperInvariant())
            {
                case "CTRL": modifiers |= Control; continue;
                case "ALT": modifiers |= Alt; continue;
                case "SHIFT": modifiers |= Shift; continue;
            }
            if (key != 0) return null;
            for (var candidate = 0x30; candidate <= 0x87; candidate++)
                if (string.Equals(KeyName(candidate), part, StringComparison.OrdinalIgnoreCase)) key = candidate;
            if (key == 0) return null;
        }
        var result = new EmotionKey(modifiers, key);
        return result.IsAllowed ? result : null;
    }
}

internal static class EmotionKeys
{
    internal static readonly IReadOnlyList<(string Name, string Label)> Emotions = new[]
    {
        ("happy", "喜び"), ("angry", "怒り"), ("sad", "悲しみ"), ("relaxed", "リラックス"), ("surprised", "驚き")
    };

    // Emotions missing from the settings use Ctrl+Alt+1 to 5; an empty text means no key.
    internal static Dictionary<string, EmotionKey?> Load(IReadOnlyDictionary<string, string>? saved)
    {
        var result = new Dictionary<string, EmotionKey?>();
        for (var i = 0; i < Emotions.Count; i++)
        {
            var name = Emotions[i].Name;
            EmotionKey? key = saved != null && saved.TryGetValue(name, out var text)
                ? EmotionKey.Parse(text) : new EmotionKey(EmotionKey.Control | EmotionKey.Alt, 0x31 + i);
            result[name] = key != null && result.ContainsValue(key) ? null : key;
        }
        return result;
    }

    internal static Dictionary<string, string> Serialize(IReadOnlyDictionary<string, EmotionKey?> keys) =>
        keys.ToDictionary(item => item.Key, item => item.Value?.ToString() ?? "");

    // What is wrong with giving this key to the emotion, or null when it can be used.
    internal static string? Problem(IReadOnlyDictionary<string, EmotionKey?> keys, string name, EmotionKey key)
    {
        if (!key.IsAllowed) return "このキーは使えません。英数字・テンキーの数字・Fキーから選んでください。";
        foreach (var (other, label) in Emotions)
            if (other != name && keys.TryGetValue(other, out var used) && used == key) return $"「{label}」で使っています。";
        return null;
    }
}

// Turns key-down and key-up reports into single presses.
internal sealed class KeyPresses
{
    // A key-up can be lost, for example to a password prompt. Repeats come at least once a second.
    private const long LostKeyUpMilliseconds = 1200;
    private readonly Dictionary<int, long> held = new();

    // Keys already down when watching starts must be released first.
    internal void Reset(IEnumerable<int> alreadyDown, long time)
    {
        held.Clear();
        foreach (var key in alreadyDown) held[key] = time;
    }

    internal bool Update(int key, bool down, long time)
    {
        if (!down) { held.Remove(key); return false; }
        var pressed = !held.TryGetValue(key, out var last) || time - last > LostKeyUpMilliseconds;
        held[key] = time;
        return pressed;
    }
}
