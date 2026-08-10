using System;
using System.Text;
using System.Threading.Tasks;
using Windows.Services.Store;

// SamuelWizeStore.exe — Microsoft Store commerce bridge for the Electron app.
// Invoked by the main process (which has package identity, so StoreContext works).
// Commands:
//   list                       -> {"ok":true,"owned":[{"key":..,"skuStoreId":..}, ...]}
//   purchase <storeId> <hwnd>  -> {"ok":true,"status":"Succeeded|AlreadyPurchased|NotPurchased|..."}
// All output is a single line of JSON on stdout. Never throws to the caller.
internal static class Program
{
    private static async Task<int> Main(string[] args)
    {
        try
        {
            if (args.Length == 0)
                return Emit("{\"ok\":false,\"error\":\"no command\"}", 1);

            var cmd = args[0].ToLowerInvariant();
            var context = StoreContext.GetDefault();

            if (cmd == "list")
            {
                var appLicense = await context.GetAppLicenseAsync();
                var sb = new StringBuilder();
                sb.Append("{\"ok\":true,\"owned\":[");
                var first = true;
                foreach (var kv in appLicense.AddOnLicenses)
                {
                    var lic = kv.Value;
                    if (lic == null || !lic.IsActive) continue;
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append("{\"key\":").Append(J(kv.Key))
                      .Append(",\"skuStoreId\":").Append(J(lic.SkuStoreId)).Append('}');
                }
                sb.Append("]}");
                return Emit(sb.ToString(), 0);
            }

            if (cmd == "purchase")
            {
                if (args.Length < 3)
                    return Emit("{\"ok\":false,\"error\":\"purchase needs <storeId> <hwnd>\"}", 1);

                var storeId = args[1];
                if (!long.TryParse(args[2], out var hwndValue))
                    return Emit("{\"ok\":false,\"error\":\"bad hwnd\"}", 1);

                // Desktop (packaged) apps must associate the StoreContext with a window
                // before showing the purchase dialog.
                WinRT.Interop.InitializeWithWindow.Initialize(context, new IntPtr(hwndValue));

                var result = await context.RequestPurchaseAsync(storeId);
                var status = result.Status.ToString();
                var err = result.ExtendedError != null ? result.ExtendedError.Message : "";
                return Emit("{\"ok\":true,\"status\":" + J(status) + ",\"error\":" + J(err) + "}", 0);
            }

            return Emit("{\"ok\":false,\"error\":\"unknown command\"}", 1);
        }
        catch (Exception ex)
        {
            return Emit("{\"ok\":false,\"error\":" + J(ex.Message) + "}", 1);
        }
    }

    private static int Emit(string json, int code)
    {
        Console.Out.WriteLine(json);
        Console.Out.Flush();
        return code;
    }

    private static string J(string s)
    {
        if (s == null) return "\"\"";
        var sb = new StringBuilder(s.Length + 2);
        sb.Append('"');
        foreach (var c in s)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }
}
