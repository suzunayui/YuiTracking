using System.Runtime.InteropServices;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Windows.System;

namespace YuiTracking;

// The emotion buttons under the preview and the rows that change their keys.
internal sealed class EmotionControls
{
    private sealed record Row(ToggleButton Show, Button Change, Button Clear);
    private readonly Dictionary<string, Row> rows = new();
    private readonly Dictionary<string, EmotionKey?> keys;
    private readonly Func<IEnumerable<(string, EmotionKey)>, IReadOnlyList<string>> register;
    private readonly Action<IReadOnlyDictionary<string, EmotionKey?>> save;
    private readonly TextBlock note = new() { FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = new Microsoft.UI.Xaml.Media.SolidColorBrush(Windows.UI.Color.FromArgb(255, 255, 150, 150)), Visibility = Visibility.Collapsed };
    private readonly TextBlock hint = new() { FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = new Microsoft.UI.Xaml.Media.SolidColorBrush(Windows.UI.Color.FromArgb(255, 157, 167, 192)), Visibility = Visibility.Collapsed };
    private readonly ToggleButton pause = new() { Padding = new Thickness(10, 3, 10, 4), FontSize = 12, MinWidth = 0 };
    private HashSet<string> available = new();
    private IReadOnlyList<string> taken = Array.Empty<string>();
    private string? active, capturing;

    [DllImport("user32.dll")] private static extern short GetKeyState(int key);

    internal EmotionControls(Panel buttons, Panel settings, IReadOnlyDictionary<string, EmotionKey?> saved, Action<string> toggle,
        Func<IEnumerable<(string, EmotionKey)>, IReadOnlyList<string>> register, Action<IReadOnlyDictionary<string, EmotionKey?>> save)
    {
        keys = new(saved);
        this.register = register;
        this.save = save;
        foreach (var (name, label) in EmotionKeys.Emotions)
        {
            var show = new ToggleButton { Content = label, Padding = new Thickness(10, 3, 10, 4), FontSize = 12, MinWidth = 0 };
            AutomationProperties.SetName(show, "表情：" + label);
            // The renderer decides what is shown; the button only follows its answer.
            show.Click += (_, _) => { show.IsChecked = active == name; toggle(name); };
            buttons.Children.Add(show);

            var change = new Button { FontSize = 12, Padding = new Thickness(8, 3, 8, 4), HorizontalAlignment = HorizontalAlignment.Stretch };
            AutomationProperties.SetName(change, label + "のキーを変更");
            ToolTipService.SetToolTip(change, "押してから、使いたいキーを押します。\n英数字・テンキーの数字・Fキーを、1つだけでも、Ctrl・Alt・Shiftと一緒でも選べます。\nEsc：やめる");
            change.Click += (_, _) => BeginCapture(name);
            change.PreviewKeyDown += (_, e) =>
            {
                if (capturing != name) return;
                e.Handled = true;
                var modifiers = (Down(VirtualKey.Control) ? EmotionKey.Control : 0) | (Down(VirtualKey.Menu) ? EmotionKey.Alt : 0) | (Down(VirtualKey.Shift) ? EmotionKey.Shift : 0);
                Capture(EmotionKey.FromPhysical((int)e.Key, (int)e.KeyStatus.ScanCode, e.KeyStatus.IsExtendedKey), modifiers);
            };
            change.LostFocus += (_, _) => { if (capturing == name) EndCapture(null); };
            var clear = new Button { Content = new FontIcon { Glyph = "\uE711", FontSize = 10 }, Width = 26, Padding = new Thickness(0), MinWidth = 0, VerticalAlignment = VerticalAlignment.Stretch };
            AutomationProperties.SetName(clear, label + "のキーをなくす");
            ToolTipService.SetToolTip(clear, "キーをなくします。画面のボタンは使えます。");
            clear.Click += (_, _) => { keys[name] = null; save(keys); Apply(); };

            var row = new Grid { ColumnSpacing = 6 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(72) });
            row.ColumnDefinitions.Add(new ColumnDefinition());
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.Children.Add(new TextBlock { Text = label, FontSize = 12, VerticalAlignment = VerticalAlignment.Center });
            Grid.SetColumn(change, 1);
            row.Children.Add(change);
            Grid.SetColumn(clear, 2);
            row.Children.Add(clear);
            settings.Children.Add(row);
            rows[name] = new Row(show, change, clear);
        }
        settings.Children.Add(note);
        settings.Children.Add(hint);
        AutomationProperties.SetName(pause, "表情のキーを一時停止");
        ToolTipService.SetToolTip(pause, "オンの間、表情のキーがすべて効かなくなります。\nチャットなどに文字を打つ前に押してください。画面の表情ボタンは使えます。");
        pause.Click += (_, _) => Apply();
        buttons.Children.Add(pause);
        Refresh();
    }

    private static bool Down(VirtualKey key) => (GetKeyState((int)key) & 0x8000) != 0;

    internal void Update(IEnumerable<string> names, string? shown)
    {
        var next = names.ToHashSet();
        var changed = !available.SetEquals(next);
        available = next;
        active = shown;
        if (changed) Apply(); else Refresh();
    }

    internal void BeginCapture(string name)
    {
        capturing = name;
        // The present keys must reach this window while a new one is being chosen.
        Apply();
        ShowNote(null);
    }

    internal void Capture(int key, int modifiers)
    {
        if (capturing == null || key is 0x10 or 0x11 or 0x12 or 0x5B or 0x5C or >= 0xA0 and <= 0xA5) return;
        if (key == (int)VirtualKey.Escape) { EndCapture(null); return; }
        var chosen = new EmotionKey(modifiers, key);
        if (EmotionKeys.Problem(keys, capturing, chosen) is string problem) { ShowNote(problem); return; }
        EndCapture(chosen);
    }

    private void EndCapture(EmotionKey? chosen)
    {
        var name = capturing!;
        capturing = null;
        if (chosen != null) { keys[name] = chosen; save(keys); }
        Apply();
    }

    private void Apply()
    {
        // A key without an emotion to show stays free for other applications.
        taken = register(capturing != null || pause.IsChecked == true ? Array.Empty<(string, EmotionKey)>() : keys.Where(item => item.Value != null && available.Contains(item.Key)).Select(item => (item.Key, item.Value!.Value)).ToList());
        ShowNote(taken.Count == 0 ? null : "ほかのアプリが使っているキーがあります：" + string.Join("、", EmotionKeys.Emotions.Where(item => taken.Contains(item.Name)).Select(item => item.Label)) + "。別のキーに変えてください。");
        Refresh();
    }

    private void ShowNote(string? text)
    {
        note.Text = text ?? "";
        note.Visibility = text == null ? Visibility.Collapsed : Visibility.Visible;
    }

    private void Refresh()
    {
        pause.Content = pause.IsChecked == true ? "表情のキー：停止中" : "表情のキーを一時停止";
        var everyday = EmotionKeys.Emotions.Where(item => keys[item.Name]?.IsEveryday == true).Select(item => item.Label).ToList();
        hint.Text = string.Join("・", everyday) + "のキーは、文字を打つときやほかのアプリの操作でも反応します。打つ前に「表情のキーを一時停止」を押してください。";
        hint.Visibility = everyday.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        foreach (var (name, _) in EmotionKeys.Emotions)
        {
            var row = rows[name];
            var key = keys[name]?.ToString();
            row.Show.IsEnabled = available.Contains(name);
            row.Show.IsChecked = active == name;
            ToolTipService.SetToolTip(row.Show, "この表情にします。もう一度押すと戻ります。" + (key == null || taken.Contains(name) ? "" : "\nキー：" + key + "（ほかのアプリを使っていても効きます）"));
            row.Change.Content = capturing == name ? "キーを押してください" : key ?? "なし";
            row.Clear.IsEnabled = key != null;
        }
    }
}
