using System.Collections.Concurrent;
using System.Reflection;
using System.Runtime.InteropServices;
using YuiTracking;
static void Check(bool condition, string name) { if (!condition) throw new Exception(name); Console.WriteLine("PASS " + name); }
[DllImport("user32.dll")] static extern bool PostThreadMessageW(uint thread, uint message, nint wParam, nint lParam);
const int Alt = EmotionKey.Alt, Control = EmotionKey.Control, Shift = EmotionKey.Shift;

var keys = EmotionKeys.Load(null);
Check(string.Join(' ', EmotionKeys.Emotions.Select(item => keys[item.Name]!.Value.ToString())) == "Ctrl+Alt+1 Ctrl+Alt+2 Ctrl+Alt+3 Ctrl+Alt+4 Ctrl+Alt+5", "defaults are Ctrl+Alt+1 to 5");
foreach (var text in new[] { "Ctrl+Alt+1", "Ctrl+Shift+F5", "Alt+Shift+Q", "Ctrl+Alt+Shift+Z", "Ctrl+Alt+Num7", "F13", "Shift+F24", "1", "Num1", "F5", "Q", "Ctrl+C", "Ctrl+Num3" })
    Check(EmotionKey.Parse(text)?.ToString() == text, text + " survives saving");
foreach (var text in new[] { null, "", "Ctrl+Alt", "Shift+Num1", "Space", "Enter", "Ctrl+Alt+1+2", "Ctrl+Alt+Delete", "Ctrl+Shift+Num1", "Ctrl+Alt+あ", "Ctrl++" })
    Check(EmotionKey.Parse(text) == null, (text ?? "nothing") + " is not accepted");
keys["sad"] = null;
var reloaded = EmotionKeys.Load(EmotionKeys.Serialize(keys));
Check(reloaded["sad"] == null && reloaded["angry"] == keys["angry"], "a removed key stays removed");
Check(EmotionKeys.Load(new Dictionary<string, string> { ["happy"] = "Ctrl+Alt+2" }) is var clash && clash["happy"]!.Value.ToString() == "Ctrl+Alt+2" && clash["angry"] == null, "one key never belongs to two emotions");
Check(EmotionKeys.Problem(keys, "happy", new(0, 0x20)) != null && EmotionKeys.Problem(keys, "happy", new(Control | Alt, 0x32))!.Contains("怒り"), "unusable and used keys are explained");
Check(EmotionKeys.Problem(keys, "happy", new(Control | Alt, 0x31)) == null && EmotionKeys.Problem(keys, "happy", new(Control | Alt, 0x33)) == null, "its own key and a freed key can be used");

Check(EmotionKeys.Problem(keys, "happy", new(0, 0x31)) == null && EmotionKeys.Problem(EmotionKeys.Load(new Dictionary<string, string> { ["sad"] = "1" }), "happy", new(0, 0x61)) == null, "1 and number pad 1 are separate keys");
Check(EmotionKey.Parse("1")!.Value is { IsWatched: true, IsEveryday: true } && EmotionKey.Parse("Ctrl+Alt+Num1")!.Value is { IsWatched: true, IsEveryday: false } && !EmotionKey.Parse("Ctrl+Alt+1")!.Value.IsWatched && !EmotionKey.Parse("F13")!.Value.IsWatched, "everyday and number pad keys still reach other applications");
int[] scans = { 0x52, 0x4F, 0x50, 0x51, 0x4B, 0x4C, 0x4D, 0x47, 0x48, 0x49 }, off = { 0x2D, 0x23, 0x28, 0x22, 0x25, 0x0C, 0x27, 0x24, 0x26, 0x21 };
Check(Enumerable.Range(0, 10).All(i => EmotionKey.FromPhysical(0x60 + i, scans[i], false) == 0x60 + i && EmotionKey.FromPhysical(off[i], scans[i], false) == 0x60 + i), "number pad digits are the same keys with and without NumLock");
Check(Enumerable.Range(0, 10).Where(i => i != 5).All(i => EmotionKey.FromPhysical(off[i], scans[i], true) == off[i]) && EmotionKey.FromPhysical(0x31, 2, false) == 0x31, "End, arrows and the top digits are not number pad digits");
var taps = new KeyPresses();
Check(taps.Update(0x31, true, 0) && !taps.Update(0x31, true, 500) && !taps.Update(0x31, true, 530) && taps.Update(0x32, true, 540) && !taps.Update(0x31, false, 600) && taps.Update(0x31, true, 650), "holding a key counts once");
Check(taps.Update(0x31, true, 5000), "a lost key-up does not disable the key");
taps.Reset(new[] { 0x31 }, 6000);
Check(!taps.Update(0x31, true, 6100) && !taps.Update(0x31, false, 6200) && taps.Update(0x31, true, 6300), "the press that chose a key does not show the emotion");

// Rare combinations, registered for a moment, so the keys in daily use are not touched.
[DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, nuint extra);
// Real input with F24, which no ordinary keyboard has and other applications ignore.
var seen = new BlockingCollection<string>();
using (var watcher = new EmotionHotkeys((name, everyday) => seen.Add(name + everyday), watchAll: true))
{
    void Tap(int repeats) { for (var i = 0; i < repeats; i++) { keybd_event(0x87, 0x76, 0, 0); Thread.Sleep(20); } keybd_event(0x87, 0x76, 2, 0); }
    watcher.Set(new[] { ("happy", new EmotionKey(0, 0x87)), ("sad", new EmotionKey(Shift, 0x87)) });
    Tap(5);
    Check(seen.TryTake(out var tapped, 2000) && tapped == "happyTrue" && !seen.TryTake(out _, 150), "a watched key works from any application and holding it counts once");
    watcher.Set(Array.Empty<(string, EmotionKey)>());
    Tap(1);
    Check(!seen.TryTake(out _, 200), "a paused key does nothing");
    watcher.Set(new[] { ("angry", new EmotionKey(0, 0x87)) });
    Tap(1);
    Check(seen.TryTake(out tapped, 2000) && tapped == "angryTrue", "a key works again after the pause");
}
var first = new EmotionKey(Control | Alt | Shift, 0x86);
var second = new EmotionKey(Control | Alt | Shift, 0x87);
var pressed = new BlockingCollection<string>();
using (var hotkeys = new EmotionHotkeys((name, everyday) => pressed.Add(name + everyday)))
{
    var threadId = (uint)typeof(EmotionHotkeys).GetField("threadId", BindingFlags.Instance | BindingFlags.NonPublic)!.GetValue(hotkeys)!;
    void Press(int index) => PostThreadMessageW(threadId, 0x0312, index, 0);
    Check(hotkeys.Set(new[] { ("happy", first), ("sad", second) }).Count == 0, "free keys are registered");
    Press(1); Press(0); Press(9);
    Check(pressed.Take() == "sadFalse" && pressed.Take() == "happyFalse", "each key reports its own emotion");
    using (var other = new EmotionHotkeys((_, _) => { }))
        Check(other.Set(new[] { ("angry", first), ("relaxed", new EmotionKey(Control | Alt | Shift, 0x85)) }).SequenceEqual(new[] { "angry" }), "a key owned by another application is reported");
    Check(hotkeys.Set(new[] { ("sad", first) }).Count == 0, "keys can be replaced at once");
    Press(0);
    Check(pressed.Take() == "sadFalse" && pressed.Count == 0, "replaced keys report the new emotion");
}
using (var after = new EmotionHotkeys((_, _) => { })) Check(after.Set(new[] { ("happy", first), ("sad", second) }).Count == 0, "closing releases every key");
