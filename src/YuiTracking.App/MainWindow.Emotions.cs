namespace YuiTracking;

public sealed partial class MainWindow
{
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern nint GetForegroundWindow();
    // A number typed into this window's own boxes is not a request for an emotion.
    private bool TypingHere() => GetForegroundWindow() == WinRT.Interop.WindowNative.GetWindowHandle(this) &&
        Microsoft.UI.Xaml.Input.FocusManager.GetFocusedElement(Root.XamlRoot) is Microsoft.UI.Xaml.Controls.TextBox;

    private void InitializeEmotions()
    {
        IReadOnlyDictionary<string, string>? saved = null;
        try { saved = AppSettings.EmotionKeyTexts; } catch (Exception ex) { App.Log(ex.Message); }
        void Toggle(string name) { if (!closing) Send(new { type = "toggleEmotion", name }); }
        try { emotionHotkeys = new EmotionHotkeys((name, everyday) => DispatcherQueue.TryEnqueue(() => { if (!everyday || !TypingHere()) Toggle(name); })); }
        catch (Exception ex) { App.Log("Emotion keys unavailable: " + ex.Message); }
        emotionControls = new EmotionControls(EmotionBar, EmotionKeyList, EmotionKeys.Load(saved), Toggle,
            keys =>
            {
                try
                {
                    var taken = emotionHotkeys?.Set(keys) ?? Array.Empty<string>();
                    if (taken.Count > 0) App.Log("Emotion keys used by another application: " + string.Join(", ", taken));
                    return taken;
                }
                catch (Exception ex) { App.Log(ex.Message); return Array.Empty<string>(); }
            },
            keys => { try { AppSettings.SaveEmotionKeys(EmotionKeys.Serialize(keys)); } catch (Exception ex) { App.Log(ex.Message); } });
    }
}
