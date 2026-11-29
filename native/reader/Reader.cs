// O leitor de tela do Harness.
//
// Um programa pequeno que o app de computador roda quando a pessoa quer pegar
// algo da tela. Ele olha o que estiver sob o mouse em outra janela, pela UI
// Automation (a mesma porta que os leitores de tela usam), e conta o que achou.
// Não interpreta nada: o app decide o que é uma mensagem, quem a escreveu e o
// que ela diz (src/shared/capture/parse.ts).
//
// Lê comandos da entrada padrão e escreve respostas na saída padrão, uma linha
// de JSON cada. As mensagens estão descritas em src/shared/capture/protocol.ts.
// As coordenadas são em pixels físicos.
//
// Escrito para o compilador que vem com o Windows (.NET Framework 4, C# 5), e
// por isso compila em qualquer máquina Windows sem nenhuma ferramenta instalada.
// Veja build.ps1.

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

        /// <summary>A janela em que todo programa feito sobre um navegador mostra a sua página.</summary>
        private const string WebContentClass = "Chrome_RenderWidgetHostHWND";

        /// <summary>Uma janela que acabou de receber o pedido de se descrever não recebe outro tão cedo.</summary>
        private const int WakeAgainMs = 4000;

        private static IntPtr lastWoken = IntPtr.Zero;
        private static readonly Stopwatch SinceWoken = new Stopwatch();

        /// <summary>Até onde se segue o caminho do elemento clicado para cima, até a janela dele.</summary>
        private const int MaxChain = 100;

        /// <summary>Descrever o que foi achado pode levar este tempo; depois, o que falta fica de fora.</summary>
        private const int TreeBudgetMs = 1200;

        private static readonly Stopwatch TreeClock = new Stopwatch();

        /// <summary>Uma mensagem nunca é mais alta que esta fração da janela; uma lista de mensagens é.</summary>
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

        /* ----------------------------------------------------------- conversa */

        private static Dictionary<string, object> Hello()
        {
            Dictionary<string, object> hello = new Dictionary<string, object>();
            hello["hello"] = 1;
            hello["protocol"] = Protocol;
            hello["reader"] = Version;
            hello["os"] = Environment.OSVersion.Version.ToString();
            try
            {
                // Tocar no elemento da própria área de trabalho prova que a porta está aberta neste computador.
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
        /// Escreve uma linha de JSON. Tudo o que fica fora do ASCII simples é escrito
        /// como sequência de escape, para que nenhum ajuste do console estrague um acento.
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

        /// <summary>O ponto de que um comando trata: o que ele informa, ou onde o mouse está.</summary>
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
                            // Não é um número: não é um processo.
                        }
                    }
                }
            }

            return pids;
        }

        /* ------------------------------------------------------------ janelas */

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
        /// A janela em que um clique neste ponto cairia, olhando através das
        /// janelas dos processos informados (a camada do próprio app é uma delas)
        /// e das janelas que não estão de fato ali: escondidas, minimizadas,
        /// encobertas ou feitas para deixar os cliques passarem.
        /// </summary>
        private static IntPtr TopWindowAt(Native.POINT point, HashSet<uint> skip)
        {
            IntPtr found = IntPtr.Zero;

            // As janelas vêm listadas da que está na frente para a que está no fundo.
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

        /// <summary>A página de navegador sob o ponto nesta janela, se a janela mostra uma ali.</summary>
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
        /// Programas feitos sobre um navegador (o Teams entre eles) só descrevem o
        /// que têm quando alguém pede. Isto pede: do jeito antigo, com uma mensagem
        /// que todo programa assim responde, e do jeito novo, olhando o conteúdo
        /// pela UI Automation. Montar a descrição leva um momento para o programa,
        /// por isso isto é chamado antes de a pessoa clicar.
        /// Os outros programas já se descrevem sozinhos e não são incomodados.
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
                    // Uma página que não está à mostra (outra aba, outra conversa) não recebe o pedido.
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
                    // É pedir um nome que faz o programa começar a descrever o que tem.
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
                    // Uma janela que não responde simplesmente não é acordada.
                }
            }

            return windows.Count;
        }

        /// <summary>
        /// Deixa a janela sob o ponto pronta para ser lida. O app chama isto várias
        /// vezes enquanto a pessoa mira, com a própria camada por cima; por isso se
        /// olha através da camada, e uma janela só recebe o pedido de vez em quando.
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

        /* ---------------------------------------------------------- elementos */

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

        /// <summary>O retângulo do elemento como x, y, largura, altura; null quando ele não tem um.</summary>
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

        /// <summary>O elemento e tudo o que há dentro dele, respeitando os limites informados.</summary>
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
                // O outro programa mudou o que está na tela enquanto ela era lida.
                truncated = true;
            }

            if (children.Count > 0)
            {
                node["children"] = children;
            }

            return node;
        }

        /// <summary>Do elemento sob o mouse até a janela dele.</summary>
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
        /// De quão fundo numa página de navegador veio a resposta: -1 quando veio
        /// de fora (respondeu a moldura em volta da página), 0 quando respondeu a
        /// própria janela da página, 1 quando só a página como um todo respondeu,
        /// e 2 quando algo dentro da página respondeu.
        /// </summary>
        private static int DepthInWebContent(List<AutomationElement> chain)
        {
            for (int index = 0; index < chain.Count; index++)
            {
                AutomationElement element = chain[index];

                // Uma página é um documento: o que for achado abaixo de um está dentro da página.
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

        /* ------------------------------------------------------------ leitura */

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
            // -2: o ponto não está sobre uma página de navegador. Fora isso, veja DepthInWebContent.
            int webDepth = -2;

            while (true)
            {
                attempts++;
                bool retry = false;
                root = RootWindowAt(point);

                if (root != IntPtr.Zero && skip.Contains(ProcessOf(root)))
                {
                    // A camada do próprio app ainda está na tela; ela sai num instante.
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
                            // Sobre uma página de navegador, a resposta tem de vir de dentro da página.
                            webDepth = DepthInWebContent(chain);
                            if (webDepth <= 0)
                            {
                                // Respondeu a moldura: o programa ainda não descreveu a página.
                                retry = true;
                            }
                            else if (webDepth == 1)
                            {
                                // Só a página inteira: ainda pode estar se preenchendo. Vale uma espera menor.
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

            // O que volta inteiro: a mensagem e o que está em volta dela (quem a escreveu fica ao
            // lado do texto, não dentro dele). Numa página de navegador sem mensagem à vista, o
            // leitor sobe os mesmos poucos passos, para que um tipo desconhecido de mensagem possa
            // ser estudado depois. Em qualquer outro lugar, só o que foi clicado.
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
                    // Windows mais antigo: a escala fica desconhecida, o retângulo continua certo.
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
