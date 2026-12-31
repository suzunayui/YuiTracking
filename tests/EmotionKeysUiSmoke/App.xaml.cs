using System.Runtime.InteropServices.WindowsRuntime;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Windows.Graphics.Imaging;
using YuiTracking;
namespace EmotionKeysUiSmoke;

// Drives the real emotion controls without taking the keyboard or focus from the user.
// Usage: EmotionKeysUiSmoke.exe <folder for result.txt and pictures>
public partial class App : Application
{
 private Window? window;
 public App() { InitializeComponent(); }
 protected override async void OnLaunched(LaunchActivatedEventArgs args)
 {
  var folder = Path.GetFullPath(Environment.GetCommandLineArgs().ElementAtOrDefault(1) ?? ".");
  var log = new List<string>();
  void Check(bool condition, string name) { log.Add((condition ? "PASS " : "FAIL ") + name); }
  try
  {
   var bar = new WrapPanel();
   var list = new StackPanel { Spacing = 4, Width = 270, HorizontalAlignment = HorizontalAlignment.Left };
   var panel = new StackPanel { Spacing = 16, Padding = new Thickness(16), Width = 520, RequestedTheme = ElementTheme.Dark, Background = new SolidColorBrush(Windows.UI.Color.FromArgb(255, 23, 27, 39)) };
   panel.Children.Add(bar); panel.Children.Add(list);
   window = new Window { Title = "YuiTracking emotion controls test", Content = panel };
   window.AppWindow.IsShownInSwitchers = false;
   window.AppWindow.MoveAndResize(new Windows.Graphics.RectInt32(-4000, -4000, 900, 600));

   var toggled = new List<string>(); List<(string Name, EmotionKey Key)> registered = new(); string[] owned = Array.Empty<string>(); string? saved = null;
   var controls = new EmotionControls(bar, list, EmotionKeys.Load(null), toggled.Add, keys => { registered = keys.ToList(); return registered.Select(k => k.Name).Intersect(owned).ToList(); },
    keys => saved = string.Join(' ', EmotionKeys.Serialize(keys).Select(item => item.Key + "=" + item.Value)));
   window.AppWindow.Show(false);
   await Task.Delay(500);
   var buttons = bar.Children.Cast<ToggleButton>().Take(5).ToList(); var pause = (ToggleButton)bar.Children[5];
   var note = (TextBlock)list.Children[^2]; var hint = (TextBlock)list.Children[^1];
   Button Change(int row) => (Button)((Grid)list.Children[row]).Children[1];
   Button Clear(int row) => (Button)((Grid)list.Children[row]).Children[2];
   void Click(ButtonBase button)
   {
    if (button is ToggleButton toggle) ((Microsoft.UI.Xaml.Automation.Provider.IToggleProvider)new Microsoft.UI.Xaml.Automation.Peers.ToggleButtonAutomationPeer(toggle)).Toggle();
    else ((Microsoft.UI.Xaml.Automation.Provider.IInvokeProvider)new Microsoft.UI.Xaml.Automation.Peers.ButtonAutomationPeer((Button)button)).Invoke();
   }
   async Task Picture(string name)
   {
    await Task.Delay(300);
    var bitmap = new RenderTargetBitmap(); await bitmap.RenderAsync(panel);
    using var stream = File.Create(Path.Combine(folder, name)).AsRandomAccessStream();
    var encoder = await BitmapEncoder.CreateAsync(BitmapEncoder.PngEncoderId, stream);
    encoder.SetPixelData(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Premultiplied, (uint)bitmap.PixelWidth, (uint)bitmap.PixelHeight, 96, 96, (await bitmap.GetPixelsAsync()).ToArray());
    await encoder.FlushAsync();
   }

   Check(buttons.All(b => !b.IsEnabled) && registered.Count == 0, "without a model every button is off and no key is taken");
   controls.Update(new[] { "happy", "angry", "sad", "surprised" }, null);
   Check(buttons.Select(b => b.IsEnabled).SequenceEqual(new[] { true, true, true, false, true }) && registered.Count == 4 && registered.All(k => k.Name != "relaxed"), "a missing emotion has no button or key");
   Click(buttons[2]); await Task.Delay(50);
   Check(toggled.SequenceEqual(new[] { "sad" }) && buttons[2].IsChecked == false, "a click asks for the emotion and waits for the answer");
   controls.Update(new[] { "happy", "angry", "sad", "surprised" }, "sad");
   Check(buttons.Select(b => b.IsChecked == true).SequenceEqual(new[] { false, false, true, false, false }), "only the shown emotion is lit");
   await Picture("emotion-active.png");

   Click(Change(0)); await Task.Delay(50);
   Check((string)Change(0).Content == "キーを押してください" && registered.Count == 0, "choosing a key frees the present keys");
   controls.Capture(0x11, EmotionKey.Control); controls.Capture(0x20, 0);
   Check(note.Visibility == Visibility.Visible && saved == null, "Space is refused");
   controls.Capture(0x32, EmotionKey.Control | EmotionKey.Alt);
   Check(note.Text.Contains("怒り") && saved == null, "another emotion's key is refused");
   await Picture("emotion-capture.png");
   controls.Capture(0x51, EmotionKey.Control | EmotionKey.Shift);
   Check((string)Change(0).Content == "Ctrl+Shift+Q" && saved!.StartsWith("happy=Ctrl+Shift+Q angry=Ctrl+Alt+2") && registered.Count == 4 && note.Visibility == Visibility.Collapsed, "a new key is saved and works at once");
   controls.BeginCapture("angry"); controls.Capture(0x1B, 0);
   Check((string)Change(1).Content == "Ctrl+Alt+2" && registered.Count == 4, "Esc keeps the old key");
   Click(Clear(1)); await Task.Delay(50);
   Check((string)Change(1).Content == "なし" && !Clear(1).IsEnabled && registered.Count == 3 && buttons[1].IsEnabled, "a key can be removed while its button stays");
   Check(hint.Visibility == Visibility.Collapsed, "combinations need no typing warning");
   for (var i = 0; i < 5; i++) { controls.BeginCapture(EmotionKeys.Emotions[i].Name); controls.Capture((i < 3 ? 0x31 : 0x61) + i, 0); }
   Check(saved == "happy=1 angry=2 sad=3 relaxed=Num4 surprised=Num5" && hint.Visibility == Visibility.Visible && hint.Text.Contains("喜び") && registered.Count == 4, "one key can be chosen and its typing warning is shown");
   Click(pause); await Task.Delay(50);
   Check(registered.Count == 0 && (string)pause.Content == "表情のキー：停止中" && buttons[0].IsEnabled, "the pause stops every key and keeps the buttons");
   await Picture("emotion-single.png");
   controls.BeginCapture("happy"); controls.Capture(0x1B, 0);
   Check(registered.Count == 0, "changing a key does not end the pause");
   Click(pause); await Task.Delay(50);
   Check(registered.Count == 4 && (string)pause.Content == "表情のキーを一時停止", "ending the pause brings the keys back");
   owned = new[] { "surprised" }; controls.Update(new[] { "happy", "angry", "sad", "relaxed", "surprised" }, "sad");
   Check(note.Text.Contains("驚き"), "a key owned by another application is explained");
   await Picture("emotion-taken.png");
   controls.Update(Array.Empty<string>(), null);
   Check(buttons.All(b => !b.IsEnabled && b.IsChecked == false) && registered.Count == 0, "removing the model frees every key");

   panel.Children.Clear();
   var guide = new ObsGuide(); var guideButton = (Button)guide.Children[0];
   panel.Children.Add(guide); panel.Children.Add(ObsGuide.CreateSteps());
   await Picture("obs-guide.png");
   panel.Width = 680; await Picture("obs-guide-wide.png"); panel.Width = 520;
   Check(ObsGuide.Summary.Contains("ARGB") && ObsGuide.Steps.Any(step => step.Contains("ARGB")), "the OBS line and steps name the ARGB format");
   Click(guideButton); await Task.Delay(400);
   Check(guideButton.Flyout.IsOpen, "the OBS line opens the steps");
   guideButton.Flyout.Hide();
  }
  catch (Exception ex) { log.Add("FAIL " + ex); }
  File.WriteAllLines(Path.Combine(folder, "result.txt"), log);
  Environment.Exit(log.Any(line => line.StartsWith("FAIL")) ? 1 : 0);
 }
}
