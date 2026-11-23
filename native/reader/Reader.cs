// The Harness screen reader.
//
// A small program the desktop app runs when the person wants to pick something
// from the screen. It looks at whatever is under the mouse in another window,
// through UI Automation (the same door screen readers use), and reports what
// it found. It interprets nothing: the app decides what is a message, who
// wrote it and what it says (src/shared/capture/parse.ts).
//
// It reads commands from standard input and writes answers to standard
// output, one line of JSON each. The messages are described in
// src/shared/capture/protocol.ts. Coordinates are physical pixels.
//
// Written for the compiler that ships with Windows (.NET Framework 4, C# 5),
// so it builds on any Windows machine with no tools installed. See build.ps1.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

namespace Harness
{
    internal static class Native
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct POINT
        {
            public int X;
            public int Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct MONITORINFO
        {
            public int Size;
            public RECT Monitor;
            public RECT Work;
            public uint Flags;
        }

        public delegate bool EnumProc(IntPtr window, IntPtr parameter);

        [DllImport("user32.dll")]
        public static extern bool GetCursorPos(out POINT point);

        [DllImport("user32.dll")]
        public static extern IntPtr WindowFromPoint(POINT point);

        [DllImport("user32.dll")]
        public static extern IntPtr GetAncestor(IntPtr window, uint flags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetClassName(IntPtr window, StringBuilder text, int max);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr window, StringBuilder text, int max);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr window, out RECT rect);

        [DllImport("user32.dll")]
        public static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr parameter);

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumProc callback, IntPtr parameter);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr window);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr window);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
        public static extern int GetWindowLong(IntPtr window, int index);

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);

        [DllImport("user32.dll")]
        public static extern IntPtr SendMessageTimeout(
            IntPtr window, uint message, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);

        [DllImport("user32.dll")]
        public static extern IntPtr MonitorFromPoint(POINT point, uint flags);

        [DllImport("user32.dll")]
        public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);

        [DllImport("shcore.dll")]
        public static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint dpiX, out uint dpiY);
    }

    internal static class Program
    {
        private const int Protocol = 1;
        private const string Version = "0.2.0";

        private const uint GaRoot = 2;
        private const uint WmGetObject = 0x003D;
        private const uint SmtoAbortIfHung = 0x0002;
        private static readonly IntPtr ObjIdClient = new IntPtr(-4);
        private const int GwlExStyle = -20;
        private const int WsExTransparent = 0x20;
        private const int WsExLayered = 0x80000;
        private const int DwmwaCloaked = 14;

        /// <summary>The window every browser-based program shows its page in.</summary>
        private const string WebContentClass = "Chrome_RenderWidgetHostHWND";

        /// <summary>A window that was just asked to describe itself is not asked again this soon.</summary>
        private const int WakeAgainMs = 4000;

        private static IntPtr lastWoken = IntPtr.Zero;
        private static readonly Stopwatch SinceWoken = new Stopwatch();

        /// <summary>How far up from the clicked element the way to its window is followed.</summary>
        private const int MaxChain = 100;

        /// <summary>Describing what was found may take this long; past it, what is missing is left out.</summary>
        private const int TreeBudgetMs = 1200;

        private static readonly Stopwatch TreeClock = new Stopwatch();

        /// <summary>A message is never taller than this share of its window; a list of messages is.</summary>
        private const double MessageShare = 0.6;

        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        private static TextWriter output;

        [MTAThread]
        private static int Main()
        {
            Json.MaxJsonLength = 16 * 1024 * 1024;
            Json.RecursionLimit = 100;
            output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
            TextReader input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));

            Say(Hello());

            string line;
            while ((line = input.ReadLine()) != null)
            {
                if (line.Trim().Length == 0)
                {
                    continue;
                }

                object id = null;
                Dictionary<string, object> reply;
                try
                {
                    Dictionary<string, object> command = Json.Deserialize<Dictionary<string, object>>(line);
                    command.TryGetValue("id", out id);
                    string name = TextOf(command, "cmd", "");
                    if (name == "bye")
                    {
                        break;
                    }

                    if (name == "wake")
                    {
                        reply = Wake(command);
                    }
                    else if (name == "read")
                    {
                        reply = Read(command);
                    }
                    else
                    {
                        reply = Failure("exception", "unknown command " + name);
                    }
                }
                catch (Exception error)
                {
                    reply = Failure("exception", error.GetType().Name + ": " + error.Message);
                }

                reply["id"] = id;
                Say(reply);
            }

            return 0;
        }

        /* ------------------------------------------------------------ talking */

        private static Dictionary<string, object> Hello()
        {
            Dictionary<string, object> hello = new Dictionary<string, object>();
            hello["hello"] = 1;
            hello["protocol"] = Protocol;
            hello["reader"] = Version;
            hello["os"] = Environment.OSVersion.Version.ToString();
            try
            {
                // Touching the desktop's own element proves the door is open on this computer.
                hello["uia"] = AutomationElement.RootElement != null;
            }
            catch (Exception error)
            {
                hello["uia"] = false;
                hello["error"] = error.GetType().Name + ": " + error.Message;
            }

            return hello;
        }

        /// <summary>
        /// Writes one line of JSON. Everything outside plain ASCII is written as
        /// an escape, so no setting of the console can garble an accent.
        /// </summary>
        private static void Say(Dictionary<string, object> message)
        {
            string json = Json.Serialize(message);
            StringBuilder ascii = new StringBuilder(json.Length + 32);
            foreach (char character in json)
            {
                if (character < 32 || character > 126)
                {
                    ascii.Append("\\u").Append(((int)character).ToString("x4"));
                }
                else
                {
                    ascii.Append(character);
                }
            }

            output.Write(ascii.ToString());
            output.Write('\n');
            output.Flush();
        }

        private static Dictionary<string, object> Failure(string error, string detail)
        {
            Dictionary<string, object> reply = new Dictionary<string, object>();
            reply["ok"] = false;
            reply["error"] = error;
            if (!string.IsNullOrEmpty(detail))
            {
                reply["detail"] = detail;
            }

            return reply;
        }

        private static string TextOf(Dictionary<string, object> command, string key, string fallback)
        {
            object value;
            return command.TryGetValue(key, out value) && value is string ? (string)value : fallback;
        }

        private static int NumberOf(Dictionary<string, object> command, string key, int fallback)
        {
            object value;
            if (!command.TryGetValue(key, out value) || value == null)
            {
                return fallback;
            }

            try
            {
                return Convert.ToInt32(value);
            }
            catch (Exception)
            {
                return fallback;
            }
        }

        /// <summary>The point a command is about: the one it gives, or where the mouse is.</summary>
        private static Native.POINT PointOf(Dictionary<string, object> command)
        {
            Native.POINT point;
            object at;
            if (command.TryGetValue("at", out at))
            {
                Dictionary<string, object> given = at as Dictionary<string, object>;
                if (given != null && given.ContainsKey("x") && given.ContainsKey("y"))
                {
                    point.X = Convert.ToInt32(given["x"]);
                    point.Y = Convert.ToInt32(given["y"]);
                    return point;
                }
            }

            Native.GetCursorPos(out point);
            return point;
        }

        private static HashSet<uint> PidsOf(Dictionary<string, object> command, string key)
        {
            HashSet<uint> pids = new HashSet<uint>();
            object value;
            if (command.TryGetValue(key, out value))
            {
                System.Collections.IEnumerable list = value as System.Collections.IEnumerable;
                if (list != null && !(value is string))
                {
                    foreach (object item in list)
                    {
                        try
                        {
                            pids.Add(Convert.ToUInt32(item));
                        }
                        catch (Exception)
                        {
                            // Not a number: not a process.
                        }
                    }
                }
            }

            return pids;
        }

        /* ------------------------------------------------------------ windows */

        private static string ClassOf(IntPtr window)
        {
            StringBuilder text = new StringBuilder(256);
            Native.GetClassName(window, text, text.Capacity);
            return text.ToString();
        }

        private static string TitleOf(IntPtr window)
        {
            StringBuilder text = new StringBuilder(512);
            Native.GetWindowText(window, text, text.Capacity);
            return text.ToString();
        }

        private static uint ProcessOf(IntPtr window)
        {
            uint processId;
            Native.GetWindowThreadProcessId(window, out processId);
            return processId;
        }

        private static string ProcessNameOf(uint processId)
        {
            try
            {
                return Process.GetProcessById((int)processId).ProcessName;
            }
            catch (Exception)
            {
                return "";
            }
        }

        private static IntPtr RootWindowAt(Native.POINT point)
        {
            IntPtr window = Native.WindowFromPoint(point);
            return window == IntPtr.Zero ? IntPtr.Zero : Native.GetAncestor(window, GaRoot);
        }

        private static bool Contains(Native.RECT rect, Native.POINT point)
        {
            return point.X >= rect.Left && point.X < rect.Right && point.Y >= rect.Top && point.Y < rect.Bottom;
        }

        private static bool IsCloaked(IntPtr window)
        {
            try
            {
                int cloaked;
                return Native.DwmGetWindowAttribute(window, DwmwaCloaked, out cloaked, sizeof(int)) == 0 && cloaked != 0;
            }
            catch (Exception)
            {
                return false;
            }
        }

        /// <summary>
        /// The window a click at this point would land on, looking through the
        /// windows of the processes given (the app's own cover is one) and
        /// through windows that are not really there: hidden, minimized,
        /// cloaked, or made to let clicks pass.
        /// </summary>
        private static IntPtr TopWindowAt(Native.POINT point, HashSet<uint> skip)
        {
            IntPtr found = IntPtr.Zero;

            // Windows are listed from the one in front to the one at the back.
            Native.EnumWindows(
                delegate(IntPtr window, IntPtr parameter)
                {
                    if (!Native.IsWindowVisible(window) || Native.IsIconic(window))
                    {
                        return true;
                    }

                    Native.RECT rect;
                    if (!Native.GetWindowRect(window, out rect) || !Contains(rect, point))
                    {
                        return true;
                    }

                    int style = Native.GetWindowLong(window, GwlExStyle);
                    bool clickThrough = (style & WsExTransparent) != 0 && (style & WsExLayered) != 0;
                    if (clickThrough || skip.Contains(ProcessOf(window)) || IsCloaked(window))
                    {
                        return true;
                    }

                    found = window;
                    return false;
                },
                IntPtr.Zero);
            return found;
        }

        private static bool IsBrowserWindow(IntPtr window)
        {
            return ClassOf(window).StartsWith("Chrome_", StringComparison.Ordinal);
        }

        /// <summary>The browser page under the point in this window, if the window shows one there.</summary>
        private static IntPtr WebContentAt(IntPtr root, Native.POINT point)
        {
            IntPtr found = IntPtr.Zero;
            if (root == IntPtr.Zero)
            {
                return found;
            }

            int seen = 0;
            Native.EnumChildWindows(
                root,
                delegate(IntPtr child, IntPtr parameter)
                {
                    seen++;
                    Native.RECT rect;
                    if (Native.IsWindowVisible(child) && ClassOf(child) == WebContentClass
                        && Native.GetWindowRect(child, out rect) && Contains(rect, point))
                    {
                        found = child;
                        return false;
                    }

                    return seen < 3000;
                },
                IntPtr.Zero);
            return found;
        }

        /// <summary>
        /// Programs built on a browser (Teams among them) only describe their
        /// contents when something asks. This asks: the old way, with a message
        /// every such program answers, and the new way, by looking at the
        /// content through UI Automation. Building the description takes the
        /// program a moment, so this is called before the person clicks.
        /// Other programs already describe themselves and are left alone.
        /// </summary>
        private static int WakeWindow(IntPtr root)
        {
            if (root == IntPtr.Zero)
            {
                return 0;
            }

            List<IntPtr> windows = new List<IntPtr>();
            if (IsBrowserWindow(root))
            {
                windows.Add(root);
            }

            int seen = 0;
            Native.EnumChildWindows(
                root,
                delegate(IntPtr child, IntPtr parameter)
                {
                    seen++;
                    // A page that is not showing (another tab, another chat) is not asked.
                    if (Native.IsWindowVisible(child) && IsBrowserWindow(child))
                    {
                        windows.Add(child);
                    }

                    return seen < 3000 && windows.Count < 60;
                },
                IntPtr.Zero);

            foreach (IntPtr window in windows)
            {
                IntPtr ignored;
                Native.SendMessageTimeout(window, WmGetObject, IntPtr.Zero, ObjIdClient, SmtoAbortIfHung, 200, out ignored);
            }

            foreach (IntPtr window in windows)
            {
                try
                {
                    // Asking for a name is what makes the program start describing its contents.
                    AutomationElement element = AutomationElement.FromHandle(window);
                    NodeOf(element, 0);
                    AutomationElement child = TreeWalker.RawViewWalker.GetFirstChild(element);
                    if (child != null)
                    {
                        NodeOf(child, 0);
                    }
                }
                catch (Exception)
                {
                    // A window that will not answer is simply not woken.
                }
            }

            return windows.Count;
        }

        /// <summary>
        /// Gets the window under the point ready to be read. The app calls this
        /// again and again while the person aims, with its own cover on top, so
        /// the cover is looked through and a window is only asked once in a while.
        /// </summary>
        private static Dictionary<string, object> Wake(Dictionary<string, object> command)
        {
            Stopwatch clock = Stopwatch.StartNew();
            IntPtr root = TopWindowAt(PointOf(command), PidsOf(command, "skipPids"));
            bool justAsked = root == lastWoken && SinceWoken.IsRunning && SinceWoken.ElapsedMilliseconds < WakeAgainMs;
            int windows = 0;
            if (root != IntPtr.Zero && !justAsked)
            {
                windows = WakeWindow(root);
                lastWoken = root;
                SinceWoken.Restart();
            }

            Dictionary<string, object> reply = new Dictionary<string, object>();
            reply["ok"] = true;
            reply["windows"] = windows;
            reply["cls"] = root == IntPtr.Zero ? "" : ClassOf(root);
            reply["ms"] = (int)clock.ElapsedMilliseconds;
            return reply;
        }

        /* ----------------------------------------------------------- elements */

        private static string Try(Func<string> read)
        {
            try
            {
                return read() ?? "";
            }
            catch (Exception)
            {
                return "";
            }
        }

        private static string IdOf(AutomationElement element)
        {
            return Try(delegate { return element.Current.AutomationId; });
        }

        private static string TypeOf(AutomationElement element)
        {
            return Try(delegate { return element.Current.ControlType.ProgrammaticName.Replace("ControlType.", ""); });
        }

        /// <summary>The element's rectangle as x, y, width, height; null when it has none.</summary>
        private static object RectOf(AutomationElement element)
        {
            try
            {
                System.Windows.Rect rect = element.Current.BoundingRectangle;
                if (rect.IsEmpty || double.IsInfinity(rect.Width) || double.IsInfinity(rect.Height)
                    || double.IsNaN(rect.X) || double.IsNaN(rect.Y))
                {
                    return null;
                }

                return new int[] { (int)rect.X, (int)rect.Y, (int)rect.Width, (int)rect.Height };
            }
            catch (Exception)
            {
                return null;
            }
        }

        private static double HeightOf(AutomationElement element)
        {
            int[] rect = RectOf(element) as int[];
            return rect == null ? 0 : rect[3];
        }

        private static Dictionary<string, object> NodeOf(AutomationElement element, int nameMax)
        {
            string name = Try(delegate { return element.Current.Name; });
            if (name.Length > nameMax)
            {
                name = name.Substring(0, nameMax);
            }

            Dictionary<string, object> node = new Dictionary<string, object>();
            node["type"] = TypeOf(element);
            node["id"] = IdOf(element);
            node["cls"] = Try(delegate { return element.Current.ClassName; });
            node["name"] = name;
            node["rect"] = RectOf(element);
            return node;
        }

        /// <summary>The element and everything inside it, within the limits given.</summary>
        private static Dictionary<string, object> TreeOf(
            AutomationElement element, int nameMax, int depthLeft, ref int nodesLeft, ref bool truncated)
        {
            Dictionary<string, object> node = NodeOf(element, nameMax);
            nodesLeft--;
            if (depthLeft <= 0)
            {
                truncated = true;
                return node;
            }

            List<object> children = new List<object>();
            try
            {
                AutomationElement child = TreeWalker.RawViewWalker.GetFirstChild(element);
                while (child != null)
                {
                    if (nodesLeft <= 0 || TreeClock.ElapsedMilliseconds > TreeBudgetMs)
                    {
                        truncated = true;
                        break;
                    }

                    children.Add(TreeOf(child, nameMax, depthLeft - 1, ref nodesLeft, ref truncated));
                    child = TreeWalker.RawViewWalker.GetNextSibling(child);
                }
            }
            catch (Exception)
            {
                // The other program changed what is on screen while it was being read.
                truncated = true;
            }

            if (children.Count > 0)
            {
                node["children"] = children;
            }

            return node;
        }

        /// <summary>From the element under the mouse up to its window.</summary>
        private static List<AutomationElement> ChainOf(AutomationElement element)
        {
            List<AutomationElement> chain = new List<AutomationElement>();
            AutomationElement current = element;
            while (current != null && chain.Count < MaxChain)
            {
                chain.Add(current);
                if (TypeOf(current) == "Window")
                {
                    break;
                }

                try
                {
                    current = TreeWalker.RawViewWalker.GetParent(current);
                }
                catch (Exception)
                {
                    break;
                }

                if (current != null && Automation.Compare(current, AutomationElement.RootElement))
                {
                    break;
                }
            }

            return chain;
        }

        /// <summary>
        /// How far inside a browser page the answer came from: -1 when it came
        /// from outside (the frame around the page answered), 0 when the page's
        /// own window answered, 1 when only the page as a whole did, and 2 when
        /// something in the page did.
        /// </summary>
        private static int DepthInWebContent(List<AutomationElement> chain)
        {
            for (int index = 0; index < chain.Count; index++)
            {
                AutomationElement element = chain[index];

                // A page is a document: anything found below one is inside the page.
                if (TypeOf(element) == "Document")
                {
                    return index == 0 ? 1 : 2;
                }

                if (Try(delegate { return element.Current.ClassName; }) == WebContentClass)
                {
                    return index == 0 ? 0 : 2;
                }
            }

            return -1;
        }

        /* --------------------------------------------------------------- read */

        private static Dictionary<string, object> Read(Dictionary<string, object> command)
        {
            Stopwatch clock = Stopwatch.StartNew();
            Native.POINT point = PointOf(command);
            HashSet<uint> skip = PidsOf(command, "skipPids");
            Regex anchor = new Regex(TextOf(command, "anchor", "^(message-body|content|author|timestamp)-"));
            int climbMax = NumberOf(command, "climbMax", 4);
            int maxNodes = NumberOf(command, "maxNodes", 400);
            int maxDepth = NumberOf(command, "maxDepth", 10);
            int nameMax = NumberOf(command, "nameMax", 4000);
            int budget = NumberOf(command, "budgetMs", 1200);
            int every = Math.Max(20, NumberOf(command, "everyMs", 150));

            List<AutomationElement> chain = null;
            int anchorIndex = -1;
            IntPtr root = IntPtr.Zero;
            string failure = "no-element";
            string detail = "";
            int attempts = 0;
            bool woke = false;
            // -2: the point is not over a browser page. Otherwise, see DepthInWebContent.
            int webDepth = -2;

            while (true)
            {
                attempts++;
                bool retry = false;
                root = RootWindowAt(point);

                if (root != IntPtr.Zero && skip.Contains(ProcessOf(root)))
                {
                    // The app's own cover is still on the screen; it leaves in a moment.
                    failure = "own-window";
                    chain = null;
                    retry = true;
                }
                else
                {
                    try
                    {
                        AutomationElement element = AutomationElement.FromPoint(new System.Windows.Point(point.X, point.Y));
                        chain = ChainOf(element);
                        anchorIndex = -1;
                        for (int index = 0; index < chain.Count; index++)
                        {
                            if (anchor.IsMatch(IdOf(chain[index])))
                            {
                                anchorIndex = index;
                                break;
                            }
                        }

                        failure = chain.Count == 0 ? "no-element" : null;
                        webDepth = -2;
                        if (anchorIndex < 0 && chain.Count > 0 && WebContentAt(root, point) != IntPtr.Zero)
                        {
                            // Over a browser page, the answer has to come from inside the page.
                            webDepth = DepthInWebContent(chain);
                            if (webDepth <= 0)
                            {
                                // The frame answered: the program has not described the page yet.
                                retry = true;
                            }
                            else if (webDepth == 1)
                            {
                                // Only the page as a whole: it may still be filling in. Worth a shorter wait.
                                retry = clock.ElapsedMilliseconds < budget / 2;
                            }
                        }
                    }
                    catch (Exception error)
                    {
                        chain = null;
                        failure = "exception";
                        detail = error.GetType().Name + ": " + error.Message;
                        retry = true;
                    }

                    if (retry && !woke)
                    {
                        WakeWindow(root);
                        woke = true;
                    }
                }

                if (!retry || clock.ElapsedMilliseconds + every > budget)
                {
                    break;
                }

                Thread.Sleep(every);
            }

            if (chain == null || chain.Count == 0)
            {
                return Failure(failure ?? "no-element", detail);
            }

            Native.RECT windowRect;
            bool hasWindowRect = Native.GetWindowRect(root, out windowRect);
            double windowHeight = hasWindowRect ? windowRect.Bottom - windowRect.Top : 0;

            // What is returned in full: the message and what is around it (who wrote it sits
            // beside the text, not inside it). In a browser page with no message in sight, the
            // same few steps up are taken, so an unknown kind of message can be studied later.
            // Anywhere else, just what was clicked.
            bool inPage = anchorIndex < 0 && webDepth >= 2;
            int start = Math.Max(anchorIndex, 0);
            AutomationElement top = chain[start];
            if (anchorIndex >= 0 || inPage)
            {
                for (int step = 1; step <= climbMax && start + step < chain.Count; step++)
                {
                    AutomationElement candidate = chain[start + step];
                    string type = TypeOf(candidate);
                    if (type == "List" || type == "Window" || type == "Document")
                    {
                        break;
                    }

                    if (windowHeight > 0 && HeightOf(candidate) > windowHeight * MessageShare)
                    {
                        break;
                    }

                    top = candidate;
                }
            }

            bool truncated = false;
            int nodesLeft = anchorIndex >= 0 ? maxNodes : Math.Min(maxNodes, inPage ? 200 : 60);
            int depth = anchorIndex >= 0 ? maxDepth : inPage ? Math.Min(maxDepth, 8) : 3;
            TreeClock.Restart();
            Dictionary<string, object> subtree = TreeOf(top, nameMax, depth, ref nodesLeft, ref truncated);

            List<object> path = new List<object>();
            foreach (AutomationElement element in chain)
            {
                path.Add(NodeOf(element, nameMax));
            }

            Dictionary<string, object> pointOut = new Dictionary<string, object>();
            pointOut["x"] = point.X;
            pointOut["y"] = point.Y;

            Dictionary<string, object> reply = new Dictionary<string, object>();
            reply["ok"] = true;
            reply["v"] = 1;
            reply["point"] = pointOut;
            reply["monitor"] = MonitorAt(point);
            reply["window"] = WindowInfo(root, hasWindowRect, windowRect);
            reply["path"] = path;
            reply["anchorIndex"] = anchorIndex;
            reply["subtree"] = subtree;
            reply["truncated"] = truncated;
            reply["webDepth"] = webDepth;
            reply["woke"] = woke;
            reply["attempts"] = attempts;
            reply["ms"] = (int)clock.ElapsedMilliseconds;
            return reply;
        }

        private static object WindowInfo(IntPtr root, bool hasRect, Native.RECT rect)
        {
            if (root == IntPtr.Zero)
            {
                return null;
            }

            Dictionary<string, object> info = new Dictionary<string, object>();
            info["cls"] = ClassOf(root);
            info["title"] = TitleOf(root);
            info["process"] = ProcessNameOf(ProcessOf(root));
            info["rect"] = hasRect
                ? (object)new int[] { rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top }
                : null;
            return info;
        }

        private static object MonitorAt(Native.POINT point)
        {
            try
            {
                IntPtr monitor = Native.MonitorFromPoint(point, 2);
                Native.MONITORINFO info = new Native.MONITORINFO();
                info.Size = Marshal.SizeOf(typeof(Native.MONITORINFO));
                if (monitor == IntPtr.Zero || !Native.GetMonitorInfo(monitor, ref info))
                {
                    return null;
                }

                double scale = 1;
                try
                {
                    uint dpiX;
                    uint dpiY;
                    if (Native.GetDpiForMonitor(monitor, 0, out dpiX, out dpiY) == 0 && dpiX > 0)
                    {
                        scale = dpiX / 96.0;
                    }
                }
                catch (Exception)
                {
                    // Older Windows: the scale stays unknown, the rectangle is still right.
                }

                Dictionary<string, object> result = new Dictionary<string, object>();
                result["x"] = info.Monitor.Left;
                result["y"] = info.Monitor.Top;
                result["w"] = info.Monitor.Right - info.Monitor.Left;
                result["h"] = info.Monitor.Bottom - info.Monitor.Top;
                result["scale"] = scale;
                return result;
            }
            catch (Exception)
            {
                return null;
            }
        }
    }
}
