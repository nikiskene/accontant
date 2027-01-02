import SwiftUI
import WebKit
import Combine

private let samlyURL = URL(string: "https://samly.cc")!
enum SamlyStyle {
    static let canvas = Color(red: 0.945, green: 0.973, blue: 0.961)
    static let ink = Color(red: 0.063, green: 0.165, blue: 0.165)
    static let teal = Color(red: 0.090, green: 0.420, blue: 0.341)
    static let mint = Color(red: 0.867, green: 0.937, blue: 0.906)
}

struct WorkspaceRoute: Identifiable {
    let title: String
    let path: String
    let icon: String
    var id: String { path }
    static let all: [Self] = [
        .init(title: "Overview", path: "/dashboard", icon: "square.grid.2x2"),
        .init(title: "Scan receipt", path: "/receipt-scanner", icon: "camera.viewfinder"),
        .init(title: "Receipt inbox", path: "/receipt-inbox", icon: "tray"),
        .init(title: "Invoices", path: "/sales-documents", icon: "doc.text"),
        .init(title: "Trips & travel expenses", path: "/trips", icon: "airplane"),
        .init(title: "Assets & depreciation", path: "/fixed-assets", icon: "archivebox"),
        .init(title: "Austrian declaration", path: "/austrian-declaration", icon: "doc.text.magnifyingglass"),
        .init(title: "Transactions", path: "/transactions", icon: "arrow.left.arrow.right"),
        .init(title: "Customers", path: "/customers", icon: "person.2"),
        .init(title: "Reports", path: "/reports", icon: "chart.bar"),
        .init(title: "Personal spending", path: "/personal-spending", icon: "chart.pie"),
        .init(title: "Companies", path: "/companies", icon: "building.2"),
        .init(title: "My account", path: "/my-account", icon: "person.crop.circle"),
        .init(title: "Company settings", path: "/settings", icon: "gearshape")
    ]
}

@MainActor private final class SessionObserver: NSObject, WKScriptMessageHandler {
    weak var workspace: Workspace?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == "samly.cc", let state = message.body as? [String: Any], let signedIn = state["signedIn"] as? Bool else { return }
        workspace?.authenticated = signedIn
        if signedIn, let token = state["token"] as? String, let userID = state["userId"] as? String {
            workspace?.session = SamlySession(userID: userID, accessToken: token)
        } else if !signedIn { workspace?.session = nil }
        if state["plans"] as? Bool == true { workspace?.wantsPlan = true }
        if let path = state["path"] as? String { workspace?.syncTitle(path) }
    }
}

@MainActor final class Workspace: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let web: WKWebView
    @Published var authenticated = false
    @Published var session: SamlySession?
    @Published var wantsPlan = false
    private let sessionObserver = SessionObserver()
    @Published var loading = false
    @Published var error: String?
    @Published var title = "Overview"
    @Published var path = "/samly/login"
    @Published var canGoBack = false
    private var observation: NSKeyValueObservation?

    init(path: String) {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        web = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        sessionObserver.workspace = self
        configuration.userContentController.add(sessionObserver, name: "samlySession")
        let sessionScript = WKUserScript(source: """
        (() => {
          function notify() {
            let authenticated = false; let token = null; let userId = null;
            try {
              for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key.startsWith('sb-') && key.endsWith('-auth-token')) {
                  const session = JSON.parse(localStorage.getItem(key));
                  authenticated = authenticated || !!session?.access_token; if(session?.access_token){token=session.access_token;userId=session.user?.id;}
                }
              }
            } catch (_) {}
            window.webkit.messageHandlers.samlySession.postMessage({ signedIn: authenticated, token, userId, path: location.pathname });
          }
          notify(); window.addEventListener('storage', notify); setInterval(notify, 1500);
        })();
        """, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        configuration.userContentController.addUserScript(sessionScript)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.isInspectable = false
        observation = web.observe(\.isLoading, options: [.new]) { [weak self] view, _ in
            let isLoading = view.isLoading
            let hasBackHistory = view.canGoBack
            Task { @MainActor [weak self] in
                self?.loading = isLoading
                self?.canGoBack = hasBackHistory
            }
        }
        if let chartURL = Bundle.main.url(forResource: "SamlyReports", withExtension: "js"),
           let chartScript = try? String(contentsOf: chartURL, encoding: .utf8) {
            configuration.userContentController.addUserScript(WKUserScript(source: chartScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        if let commerceURL = Bundle.main.url(forResource: "SamlyCommerce", withExtension: "js"),
           let commerce = try? String(contentsOf: commerceURL, encoding: .utf8) {
            configuration.userContentController.addUserScript(WKUserScript(source: commerce, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        installTheme(configuration)
        open(path)
    }
    private func installTheme(_ configuration: WKWebViewConfiguration) {
        guard let url = Bundle.main.url(forResource: "SamlyTheme", withExtension: "css"),
              let css = try? String(contentsOf: url, encoding: .utf8),
              let encoded = try? JSONSerialization.data(withJSONObject: [css]),
              let json = String(data: encoded, encoding: .utf8) else { return }
        let source = """
        (() => {
          if (location.hostname !== 'samly.cc' || document.contentType !== 'text/html') return;
          document.documentElement.classList.add('samly-app-theme');
          const style = document.createElement('style'); style.id = 'samly-native-theme';
          style.textContent = \(json)[0]; document.head.appendChild(style);
          function decorate() {
            document.querySelectorAll('#root > .relative.min-h-screen.bg-slate-950').forEach(el => el.classList.add('samly-auth-screen'));
            document.querySelectorAll('#root header').forEach(el => {
              if (el.querySelector('select')) el.classList.add('samly-workspace-header');
            });
            document.querySelectorAll('button').forEach(el => {
              if (el.textContent.trim() === 'Take a tour') el.classList.add('samly-replay-tour');
            });
          }
          decorate(); new MutationObserver(decorate).observe(document.getElementById('root'), {childList:true, subtree:true});
        })();
        """
        configuration.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }
    func open(_ path: String) {
        error = nil
        syncTitle(path)
        guard let url = URL(string: path, relativeTo: samlyURL)?.absoluteURL,
              url.host == samlyURL.host, url.scheme == "https" else { return }
        web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
    }
    func syncTitle(_ path: String) {
        self.path = path
        if let route = WorkspaceRoute.all.first(where: { $0.path == path }) { title = route.title }
        else if path.hasPrefix("/samly/legal") { title = "Legal & privacy" }
        else if path == "/schedule" { title = "Book a call" }
        else if path == "/samly/login" { title = "Sign in" }
        else { title = "Samly" }
    }
    func reload() { error = nil; web.reloadFromOrigin() }
    func printPage() {
        let controller = UIPrintInteractionController.shared
        controller.printFormatter = web.viewPrintFormatter()
        controller.present(animated: true)
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    private var downloadedFile: URL?
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let file = directory.appendingPathComponent((suggestedFilename as NSString).lastPathComponent)
            downloadedFile = file
            completionHandler(file)
        } catch { self.error = error.localizedDescription; completionHandler(nil) }
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloadedFile else { return }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = web
        sheet.popoverPresentationController?.sourceRect = CGRect(x: web.bounds.midX, y: 1, width: 1, height: 1)
        sheet.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        present(sheet)
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) { self.error = error.localizedDescription }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === web else { return }
        error = nil
        canGoBack = webView.canGoBack
        if let route = WorkspaceRoute.all.first(where: { $0.path == webView.url?.path }) { title = route.title }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError failure: Error) {
        if (failure as NSError).code != NSURLErrorCancelled { error = failure.localizedDescription }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError failure: Error) {
        if (failure as NSError).code != NSURLErrorCancelled { error = failure.localizedDescription }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { if webView === web { reload() } else { webView.reload() } }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.shouldPerformDownload { decisionHandler(.download); return }
        if url.host == "checkout.stripe.com" || url.host == "billing.stripe.com" {
            wantsPlan = true; decisionHandler(.cancel); return
        }
        if url.scheme == "about" || url.scheme == "blob" { decisionHandler(.allow); return }
        if url.scheme == "https", let host = url.host, host == "samly.cc" || host.hasSuffix(".samly.cc") {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            if ["https", "http", "mailto", "tel"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
        }
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard action.targetFrame == nil else { return nil }
        let preview = SamlyDocumentPreview(configuration: configuration)
        preview.web.navigationDelegate = self
        preview.web.uiDelegate = self
        let navigation = UINavigationController(rootViewController: preview)
        present(navigation)
        return preview.web
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: "Samly", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: "Samly", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Continue", style: .default) { _ in completionHandler(true) })
        present(alert)
    }
    private func present(_ controller: UIViewController) {
        guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
              var presenter = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController else { return }
        while let next = presenter.presentedViewController { presenter = next }
        presenter.present(controller, animated: true)
    }
}

struct SamlyWebView: UIViewRepresentable {
    let workspace: Workspace
    func makeUIView(context: Context) -> WKWebView { workspace.web }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

struct WorkspacePane: View {
    @ObservedObject var workspace: Workspace
    var label: String
    var body: some View {
        VStack(spacing: 0) {
            if workspace.authenticated {
            HStack(spacing: 12) {
                Button { workspace.web.goBack() } label: { Image(systemName: "chevron.left") }
                    .disabled(!workspace.canGoBack).accessibilityLabel("Go back")
                Menu {
                    ForEach(WorkspaceRoute.all) { route in
                        Button { workspace.open(route.path) } label: { Label(route.title, systemImage: route.icon) }
                    }
                } label: {
                    HStack { VStack(alignment: .leading, spacing: 2) {
                        if !label.isEmpty { Text(label).font(.caption2).foregroundStyle(.secondary) }
                        Text(workspace.title).font(.system(.subheadline, design: .rounded, weight: .semibold)).lineLimit(1)
                    }; Image(systemName: "chevron.down").font(.caption) }
                }
                Spacer(minLength: 0)
                Button { workspace.open("/receipt-scanner") } label: { Image(systemName: "camera.viewfinder") }
                    .accessibilityLabel("Scan a receipt")
                Button { workspace.reload() } label: { Image(systemName: "arrow.clockwise") }
                    .accessibilityLabel("Reload workspace")
                Menu {
                    Button("Print", systemImage: "printer") { workspace.printPage() }
                } label: { Image(systemName: "ellipsis.circle") }.accessibilityLabel("More actions")
                ShareLink(item: workspace.web.url ?? samlyURL) { Image(systemName: "square.and.arrow.up") }
            }.padding(.horizontal, 16).frame(minHeight: 52).background(SamlyStyle.canvas)
            }
            ZStack(alignment: .top) {
                SamlyWebView(workspace: workspace)
                if workspace.loading { ProgressView().padding(10).background(.regularMaterial, in: Capsule()).padding(8) }
                if let error = workspace.error {
                    ContentUnavailableView {
                        Label("Unable to load Samly", systemImage: "wifi.exclamationmark")
                    } description: { Text(error) } actions: {
                        Button("Try again") { workspace.reload() }.buttonStyle(.borderedProminent)
                    }.frame(maxWidth: .infinity, maxHeight: .infinity).background(.background)
                }
            }
        }
    }
}

struct ContentView: View {
    @StateObject private var subscriptions = SamlySubscriptions()
    @State private var showPlan = false
    @State private var showDeletion = false
    @StateObject private var primary = Workspace(path: "/samly/login")
    @StateObject private var secondary = Workspace(path: "/receipt-inbox")
    @AppStorage("duoEnabled") private var duoEnabled = true
    @AppStorage("duoFraction") private var fraction = 0.5
    @AppStorage("samlyWelcomeSeenV2") private var welcomeSeen = false
    #if DEBUG
    @State private var showAbout = ProcessInfo.processInfo.arguments.contains("-SamlyShowAbout")
    #else
    @State private var showAbout = false
    #endif
    @State private var replayWelcome = false
    @Environment(\.dynamicTypeSize) private var textSize
    private var showingWelcome: Bool { (!welcomeSeen && !primary.authenticated) || replayWelcome }
    private func proceed(_ path: String) {
        welcomeSeen = true
        replayWelcome = false
        primary.open(path)
    }
    private func openFooterRoute(_ path: String) {
        guard primary.path != path else { return }
        primary.open(path)
    }
    private func footerLabel(_ title: String, icon: String, selected: Bool = false, scanner: Bool = false) -> some View {
        VStack(spacing: 4) {
            Image(systemName: icon)
                .font(.system(size: 20, weight: scanner ? .semibold : .regular))
                .foregroundStyle(scanner ? Color.white : selected ? SamlyStyle.teal : SamlyStyle.ink.opacity(0.65))
                .frame(width: 40, height: 28)
                .background(scanner ? SamlyStyle.teal : Color.clear, in: RoundedRectangle(cornerRadius: 9))
            Text(title).font(.system(size: 11, weight: selected || scanner ? .semibold : .regular))
                .foregroundStyle(selected || scanner ? SamlyStyle.teal : SamlyStyle.ink.opacity(0.65))
                .lineLimit(1).minimumScaleFactor(0.8)
        }.frame(maxWidth: .infinity, minHeight: 52).contentShape(Rectangle())
    }
    private var quickNavigation: some View {
        HStack(spacing: 0) {
            Button { openFooterRoute("/dashboard") } label: { footerLabel("Home", icon: "house", selected: primary.path == "/dashboard") }
            Button { openFooterRoute("/sales-documents") } label: { footerLabel("Sales", icon: "doc.text", selected: primary.path == "/sales-documents") }
            Button { openFooterRoute("/receipt-scanner") } label: { footerLabel("Scan", icon: "camera.viewfinder", selected: primary.path == "/receipt-scanner", scanner: true) }
                .accessibilityLabel("Scan a receipt")
            Button { openFooterRoute("/new-expense") } label: { footerLabel("Costs", icon: "receipt", selected: primary.path == "/new-expense") }
            Menu {
                ForEach(WorkspaceRoute.all) { route in
                    Button { openFooterRoute(route.path) } label: { Label(route.title, systemImage: route.icon) }
                }
            } label: { footerLabel("More", icon: "ellipsis") }
        }.buttonStyle(.plain).padding(.horizontal, 8).padding(.top, 6)
            .background(SamlyStyle.canvas)
            .overlay(alignment: .top) { Divider() }
            .accessibilityElement(children: .contain).accessibilityLabel("Quick navigation")
    }
    var body: some View {
        GeometryReader { geometry in
            let supportsDuo = geometry.size.width >= 660 && geometry.size.height >= 600 && !textSize.isAccessibilitySize && !primary.path.hasPrefix("/samly/")
            let availableWidth = max(1, geometry.size.width - 18)
            let minimumFraction = min(0.5, max(0.35, 320 / availableWidth))
            let actualFraction = min(1 - minimumFraction, max(minimumFraction, fraction))
            VStack(spacing: 0) {
                HStack {
                    Button { replayWelcome = true } label: {
                        HStack(spacing: 9) {
                            Image("SamlyLogo").resizable().scaledToFit().frame(width: 38, height: 38).accessibilityHidden(true)
                            Text("Samly").font(.system(.title3, design: .rounded, weight: .bold))
                        }
                    }.buttonStyle(.plain).accessibilityLabel("Samly welcome")
                    Spacer()
                    if supportsDuo && primary.authenticated && !showingWelcome {
                        Button { duoEnabled.toggle() } label: { Label(duoEnabled ? "Single" : "Duo", systemImage: "rectangle.split.2x1") }
                            .font(.subheadline).buttonStyle(.bordered)
                    }
                    if primary.authenticated {
                        Button { showPlan = true } label: { Label("Plan", systemImage: "person.crop.circle.badge.checkmark").labelStyle(.iconOnly).font(.title3).frame(minWidth: 44, minHeight: 44) }.accessibilityLabel("Your plan and upgrade")
                    }
                    if primary.authenticated {
                        Menu {
                            Button("My account", systemImage: "person.crop.circle") { primary.open("/my-account") }
                            Button("Companies", systemImage: "building.2") { primary.open("/companies") }
                            Button("Company settings", systemImage: "gearshape") { primary.open("/settings") }
                            Button("Delete account", role: .destructive) { showDeletion = true }
                        } label: { Image(systemName: "person.crop.circle").frame(minWidth: 44, minHeight: 44) }.accessibilityLabel("Account settings")
                    }
                    Button { showAbout = true } label: { Image(systemName: "info.circle").font(.title3).frame(minWidth: 44, minHeight: 44) }
                        .accessibilityLabel("About Samly and help")
                }.padding(.horizontal, 16).padding(.vertical, 4).foregroundStyle(SamlyStyle.ink).background(SamlyStyle.canvas)
                if showingWelcome {
                    SamlyWelcomeView(isReturning: primary.authenticated, onContinue: proceed)
                } else if supportsDuo && duoEnabled && primary.authenticated {
                    HStack(spacing: 0) {
                        WorkspacePane(workspace: primary, label: "MAIN WORKSPACE").frame(width: availableWidth * actualFraction)
                        Rectangle().fill(SamlyStyle.mint).frame(width: 18)
                            .overlay { Capsule().fill(SamlyStyle.teal.opacity(0.55)).frame(width: 4, height: 40) }
                            .gesture(DragGesture(coordinateSpace: .named("duo")).onChanged { value in
                                fraction = min(1 - minimumFraction, max(minimumFraction, value.location.x / availableWidth))
                            })
                            .accessibilityLabel("Workspace divider")
                            .accessibilityAdjustableAction { direction in
                                fraction = min(1 - minimumFraction, max(minimumFraction, actualFraction + (direction == .increment ? 0.05 : -0.05)))
                            }
                        WorkspacePane(workspace: secondary, label: "SUPPORTING WORKSPACE")
                    }.coordinateSpace(name: "duo")
                } else { WorkspacePane(workspace: primary, label: "") }
            }.background(SamlyStyle.canvas).tint(SamlyStyle.teal)
                .onChange(of: primary.authenticated) { _, authenticated in
                    if authenticated {
                        welcomeSeen = true
                        secondary.open("/receipt-inbox")
                    } else { primary.open("/samly/login"); secondary.open("/samly/login") }
                }
                .task(id: primary.session) { await subscriptions.configure(primary.session) }
                .onChange(of: primary.wantsPlan) { _, wants in
                    if wants { showPlan = true; primary.wantsPlan = false }
                }
                .onChange(of: secondary.wantsPlan) { _, wants in
                    if wants { showPlan = true; secondary.wantsPlan = false }
                }
                .sheet(isPresented: $showDeletion) { SamlyDeletionView(workspace: primary) }
                .sheet(isPresented: $showPlan, onDismiss: {
                    if primary.web.url?.path == "/samly/app" { primary.open("/dashboard") }
                }) {
                    SamlyPlanView(store: subscriptions, onContinue: { showPlan = false; primary.open("/dashboard"); secondary.reload() }, onSetup: { showPlan = false; primary.open("/samly/signup") })
                }
                .sheet(isPresented: $showAbout) {
                    SamlyAboutView(onWelcome: { showAbout = false; replayWelcome = true }, onOpen: { path in showAbout = false; proceed(path) })
                }
        }.preferredColorScheme(.light)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if primary.authenticated && !showingWelcome { quickNavigation }
            }
    }
}

// Keep receipt/PDF popups separate from the unsaved accounting workspace.
@MainActor private final class SamlyDocumentPreview: UIViewController {
    let web: WKWebView
    init(configuration: WKWebViewConfiguration) {
        web = WKWebView(frame: .zero, configuration: configuration)
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }
    override func loadView() { view = web }
    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Document preview"
        navigationItem.rightBarButtonItem = UIBarButtonItem(barButtonSystemItem: .done, target: self, action: #selector(closePreview))
        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Print", style: .plain, target: self, action: #selector(printPreview))
    }
    @objc private func closePreview() { dismiss(animated: true) }
    @objc private func printPreview() {
        let controller = UIPrintInteractionController.shared
        controller.printFormatter = web.viewPrintFormatter()
        controller.present(animated: true)
    }
}
