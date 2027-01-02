using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Input;

namespace YuiTracking;

// "VSLOTSと連動": wears a second avatar while the linked player's machine is in a hit.
public sealed partial class MainWindow
{
    private VslotsLink? vslotsLink;
    private AppSettings.VslotsSettings vslots = new();
    private VslotsLink.State vslotsState = new(VslotsLink.Connection.Off);
    private byte[]? hitModelBytes;
    private int hitModelRequestId;
    private bool hitModelReady, hitModelLoading, tryingHit;
    private string? hitModelError;
    private Microsoft.UI.Dispatching.DispatcherQueueTimer? tryHitTimer;

    private bool VslotsActive => vslots.Key != null && vslots.Enabled;

    private void InitializeVslots()
    {
        try
        {
            vslots = AppSettings.Vslots;
            // The address can be changed only for checks against a server on this PC.
            vslotsLink = new VslotsLink(state => DispatcherQueue.TryEnqueue(() =>
            {
                if (closing || !VslotsActive) return;
                ApplyVslotsState(state);
            }), Environment.GetEnvironmentVariable("YUITRACKING_VSLOTS"));
            if (VslotsActive) vslotsLink.Start(vslots.Key!);
        }
        catch (Exception ex) { App.Log("VSLOTS link: " + ex.Message); }
        tryHitTimer = DispatcherQueue.CreateTimer(); tryHitTimer.Interval = TimeSpan.FromSeconds(5); tryHitTimer.IsRepeating = false;
        tryHitTimer.Tick += (_, _) => { tryingHit = false; SendHit(); UpdateVslotsPanel(); };
        UpdateVslotsPanel();
    }

    private void ApplyVslotsState(VslotsLink.State state)
    {
        if (state.Connection != vslotsState.Connection) App.Log("VSLOTS link: " + state.Connection);
        vslotsState = state;
        if (state.Connection == VslotsLink.Connection.Revoked)
        {
            SaveVslots(vslots with { Key = null, Name = null });
            _ = LoadHitModelAsync();
        }
        else if (state.Connection == VslotsLink.Connection.Connected && state.Name != vslots.Name) SaveVslots(vslots with { Name = state.Name });
        SendHit(); UpdateVslotsPanel();
    }

    private void SaveVslots(AppSettings.VslotsSettings value)
    {
        vslots = value;
        try { AppSettings.SaveVslots(value); } catch (Exception ex) { Report(ex); }
    }

    private void SendHit() => Send(new { type = "hit", value = tryingHit || (VslotsActive && vslotsState.Hit) });

    /// <summary>Keeps the second avatar in memory only while the link is used.</summary>
    private async Task LoadHitModelAsync()
    {
        var requestId = ++hitModelRequestId;
        hitModelReady = hitModelLoading = false; hitModelError = null; hitModelBytes = null;
        if (!ready || closing) return;
        if (!VslotsActive || vslots.HitVrmPath == null) { Send(new { type = "clearHit" }); UpdateVslotsPanel(); return; }
        hitModelLoading = true; UpdateVslotsPanel();
        try
        {
            var bytes = await ReadVrmAsync(vslots.HitVrmPath);
            if (closing || requestId != hitModelRequestId) return;
            hitModelBytes = bytes;
            Send(new { type = "loadHit", requestId });
        }
        catch (Exception ex) { App.Log(ex.Message); HitModelLoaded(requestId, ex.Message); }
    }

    private void HitModelLoaded(int requestId, string? error)
    {
        if (requestId != hitModelRequestId) return;
        // A file that cannot be read must not leave the previous choice on screen.
        if (error != null) Send(new { type = "clearHit" });
        hitModelBytes = null; hitModelLoading = false; hitModelReady = error == null; hitModelError = error;
        UpdateVslotsPanel();
    }

    private void UpdateVslotsPanel()
    {
        var linked = vslots.Key != null;
        VslotsPairing.Visibility = linked ? Visibility.Collapsed : Visibility.Visible;
        VslotsLinked.Visibility = linked ? Visibility.Visible : Visibility.Collapsed;
        VslotsEnabled.IsChecked = vslots.Enabled;
        VslotsPickButton.IsEnabled = vslots.Enabled;
        VslotsTryButton.IsEnabled = hitModelReady && !tryingHit;
        VslotsAvatar.Text = vslots.HitVrmPath == null ? "まだ選んでいません"
            : Path.GetFileNameWithoutExtension(vslots.HitVrmPath) + (hitModelLoading ? "（読み込み中…）" : "");
        if (!linked)
        {
            VslotsStatus.Text = vslotsState.Connection == VslotsLink.Connection.Revoked ? "連動が切れました。もう一度使うときは、コードを入れ直してください。" : "";
            return;
        }
        var who = string.IsNullOrEmpty(vslots.Name) ? "" : vslots.Name + " さん：";
        VslotsStatus.Text = !vslots.Enabled ? who + "連動は止めています。"
            : hitModelError != null ? "アタリ中のアバターを読み込めませんでした：" + hitModelError
            : who + (vslotsState.Connection switch
            {
                VslotsLink.Connection.Connected => !vslotsState.InHall ? "入店を待っています。" : vslotsState.Hit ? "アタリ中！" : "入店中です。アタリを待っています。",
                VslotsLink.Connection.Lost => "VSLOTSにつながりません。つなぎ直しています…",
                _ => "つないでいます…",
            });
    }

    private async void VslotsPair_Click(object sender, RoutedEventArgs e) => await PairVslotsAsync();
    private async void VslotsCode_KeyDown(object sender, KeyRoutedEventArgs e)
    {
        if (e.Key != Windows.System.VirtualKey.Enter) return;
        e.Handled = true; await PairVslotsAsync();
    }

    private async Task PairVslotsAsync()
    {
        if (vslotsLink == null || !VslotsPairButton.IsEnabled) return;
        if (VslotsLink.NormalizeCode(VslotsCode.Text) is not string code) { VslotsStatus.Text = "連動コードは8文字です。"; return; }
        VslotsPairButton.IsEnabled = false; VslotsStatus.Text = "つないでいます…";
        try
        {
            var pairing = await vslotsLink.PairAsync(code);
            if (closing) return;
            VslotsCode.Text = "";
            vslotsState = new(VslotsLink.Connection.Connecting);
            SaveVslots(vslots with { Enabled = true, Key = pairing.Key, Name = pairing.Name });
            vslotsLink.Start(pairing.Key);
            UpdateVslotsPanel();
            await LoadHitModelAsync();
        }
        catch (Exception ex) { App.Log("VSLOTS pairing failed: " + ex.Message); VslotsStatus.Text = ex.Message; }
        finally { VslotsPairButton.IsEnabled = true; }
    }

    private async void VslotsEnabled_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            SaveVslots(vslots with { Enabled = VslotsEnabled.IsChecked == true });
            StopTryingHit();
            if (VslotsActive) { vslotsState = new(VslotsLink.Connection.Connecting); vslotsLink?.Start(vslots.Key!); }
            else { vslotsLink?.Stop(); vslotsState = new(VslotsLink.Connection.Off); }
            SendHit(); await LoadHitModelAsync();
        }
        catch (Exception ex) { Report(ex); }
    }

    private async void VslotsPick_Click(object sender, RoutedEventArgs e)
    {
        if (!ready) return;
        try
        {
            if (await PickVrmAsync("アタリ中のアバターを選ぶ", vslots.HitVrmPath) is not string file) return;
            StopTryingHit();
            SaveVslots(vslots with { HitVrmPath = Path.GetFullPath(file) });
            await LoadHitModelAsync();
        }
        catch (Exception ex) { Report(ex); }
    }

    private void VslotsTry_Click(object sender, RoutedEventArgs e)
    {
        if (!hitModelReady) return;
        tryingHit = true; tryHitTimer?.Start(); SendHit(); UpdateVslotsPanel();
    }

    private void StopTryingHit() { tryHitTimer?.Stop(); tryingHit = false; }

    private async void VslotsUnlink_Click(object sender, RoutedEventArgs e)
    {
        if (vslots.Key is not string key) return;
        try
        {
            StopTryingHit();
            SaveVslots(vslots with { Key = null, Name = null });
            vslotsState = new(VslotsLink.Connection.Off);
            SendHit(); await LoadHitModelAsync(); UpdateVslotsPanel();
            if (vslotsLink != null) await vslotsLink.UnlinkAsync(key);
        }
        catch (Exception ex) { Report(ex); }
    }
}
