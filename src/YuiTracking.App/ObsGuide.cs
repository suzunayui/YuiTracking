using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Media;

namespace YuiTracking;

// One always-visible line with the OBS settings. Clicking it opens the full steps.
public sealed class ObsGuide : Grid
{
    public const string StartToolTip = "透過背景のアバター映像を仮想カメラへ出力します。\nOBS側の設定は、下の「OBSの設定」を押すと確認できます。";
    public const string Summary = "OBSの設定：映像キャプチャデバイス → YuiTracking Camera → 映像フォーマット「ARGB」";
    public static readonly string[] Steps =
    {
        "YuiTrackingで「仮想カメラ出力を開始」を押します。",
        "OBSの「ソース」で「＋」を押し、「映像キャプチャデバイス」を追加します。",
        "「デバイス」で「YuiTracking Camera」を選びます。",
        "「解像度/FPS タイプ」を「カスタム」にし、「解像度」を1280x720、「FPS」を60にします。",
        "「映像フォーマット」を「ARGB」にします。これでアバターの背景が透過になります。"
    };
    public const string Help = "背景が透けないときは、映像フォーマットが「ARGB」になっているか確認してください。\nデバイスの一覧に出ないときは、OBSのこの設定画面を開き直してください。";
    private readonly Button button;

    public ObsGuide()
    {
        var line = new Grid { ColumnSpacing = 12 };
        line.ColumnDefinitions.Add(new ColumnDefinition()); line.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var more = new TextBlock { Text = "手順を見る", FontSize = 12, VerticalAlignment = VerticalAlignment.Center, Foreground = new SolidColorBrush(Windows.UI.Color.FromArgb(255, 66, 197, 255)) }; SetColumn(more, 1);
        line.Children.Add(new TextBlock { Text = Summary, FontSize = 12, TextWrapping = TextWrapping.Wrap }); line.Children.Add(more);
        button = new Button
        {
            Content = line,
            HorizontalAlignment = HorizontalAlignment.Stretch, HorizontalContentAlignment = HorizontalAlignment.Stretch, Padding = new Thickness(8, 4, 8, 4),
            Flyout = new Flyout { Content = CreateSteps(), Placement = FlyoutPlacementMode.Top }
        };
        ToolTipService.SetToolTip(button, "OBSで背景を透過にして映す手順を表示します。");
        Children.Add(button);
    }

    public static StackPanel CreateSteps()
    {
        var panel = new StackPanel { Spacing = 8, MaxWidth = 400 };
        panel.Children.Add(new TextBlock { Text = "OBSに映す手順", FontSize = 16, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold });
        for (var i = 0; i < Steps.Length; i++)
        {
            var row = new Grid { ColumnSpacing = 8 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto }); row.ColumnDefinitions.Add(new ColumnDefinition());
            var step = new TextBlock { Text = Steps[i], TextWrapping = TextWrapping.Wrap }; SetColumn(step, 1);
            row.Children.Add(new TextBlock { Text = (i + 1) + "." }); row.Children.Add(step); panel.Children.Add(row);
        }
        panel.Children.Add(new TextBlock { Text = Help, FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = new SolidColorBrush(Windows.UI.Color.FromArgb(255, 173, 182, 205)) });
        return panel;
    }
}
