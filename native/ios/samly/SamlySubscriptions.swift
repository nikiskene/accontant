import SwiftUI
import StoreKit
import WebKit
import Combine

struct SamlySession: Equatable {
    let userID: String
    let accessToken: String
}
struct SamlyPlanStatus: Decodable {
    let accountId: String
    let unlimited: Bool
    let kind: String
    let ready: Bool
    let usage: Usage
    struct Usage: Decodable { let customers: Int; let invoices: Int; let receipts: Int }
}

@MainActor final class SamlySubscriptions: ObservableObject {
    static let productID = "cc.samly.app.monthly"
    @Published var product: Product?
    @Published var status: SamlyPlanStatus?
    @Published var message = ""
    @Published var busy = false
    private var session: SamlySession?
    private var updates: Task<Void, Never>?
    private let endpoint = URL(string: "https://ndktajhxihahgfdcsuij.supabase.co/functions/v1/samly-apple-subscription")!
    init() {
        updates = Task { [weak self] in
            for await result in Transaction.updates {
                guard let self, let account = self.status?.accountId,
                      case .verified(let transaction) = result,
                      transaction.productID == Self.productID,
                      transaction.appAccountToken?.uuidString.lowercased() == account.lowercased() else { continue }
                do { try await self.verify(result) } catch { self.message = error.localizedDescription }
            }
        }
    }
    deinit { updates?.cancel() }
    private func request(_ body: [String: String], session: SamlySession) async throws -> Data {
        var req = URLRequest(url: endpoint); req.httpMethod = "POST"
        req.setValue("Bearer \(session.accessToken)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: req)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            throw NSError(domain: "Samly", code: 1, userInfo: [NSLocalizedDescriptionKey: json?["error"] as? String ?? "Could not check your plan. Please try again."])
        }
        return data
    }
    func configure(_ value: SamlySession?) async {
        if value?.userID != session?.userID { status = nil; message = "" }
        session = value
        guard let value else { return }
        do {
            async let fetched = Product.products(for: [Self.productID])
            try await refresh()
            let fetchedProducts = try await fetched
            product = fetchedProducts.first
            guard session?.userID == value.userID else { return }
            // Recover only purchases bound to this Samly account; never charge automatically.
            for await result in Transaction.currentEntitlements {
                if case .verified(let transaction) = result,
                   transaction.productID == Self.productID,
                   transaction.appAccountToken?.uuidString.lowercased() == status?.accountId.lowercased() {
                    try await verify(result)
                }
            }
        } catch { if session?.userID == value.userID { message = error.localizedDescription } }
    }
    func refresh() async throws {
        guard let current = session else { return }
        let data = try await request(["action": "status"], session: current)
        guard session?.userID == current.userID else { return }
        status = try JSONDecoder().decode(SamlyPlanStatus.self, from: data)
    }
    func reload() async { await configure(session) }
    private func verify(_ result: VerificationResult<StoreKit.Transaction>) async throws {
        guard let current = session, let account = status?.accountId,
              case .verified(let transaction) = result,
              transaction.productID == Self.productID,
              transaction.appAccountToken?.uuidString.lowercased() == account.lowercased() else {
            throw NSError(domain: "Samly", code: 2, userInfo: [NSLocalizedDescriptionKey: "This purchase belongs to another Samly account."])
        }
        _ = try await request(["action": "verify", "signedTransaction": result.jwsRepresentation], session: current)
        guard session?.userID == current.userID else { return }
        try await refresh()
        await transaction.finish()
        message = status?.unlimited == true ? "Your Samly upgrade is active." : "Purchase recorded. Your current plan status is shown above."
    }
    func purchase() async {
        guard !busy, let product, let account = status?.accountId, let uuid = UUID(uuidString: account) else { return }
        busy = true; defer { busy = false }
        do {
            try await refresh()
            guard status?.unlimited == false, status?.ready == true else { return }
            switch try await product.purchase(options: [.appAccountToken(uuid)]) {
            case .success(let result): try await verify(result)
            case .pending: message = "Apple is still processing the purchase. You can continue with the free plan."
            case .userCancelled: message = "You can keep using Samly Free."
            @unknown default: message = "The purchase was not completed. Please try again."
            }
        } catch { message = error.localizedDescription }
    }
    func restore() async {
        guard !busy, session != nil else { return }
        busy = true; defer { busy = false }
        do {
            try await refresh(); try await AppStore.sync(); var found = false
            for await result in Transaction.currentEntitlements {
                if case .verified(let transaction) = result,
                   transaction.productID == Self.productID,
                   transaction.appAccountToken?.uuidString.lowercased() == status?.accountId.lowercased() {
                    try await verify(result); found = true
                }
            }
            if !found { message = "No current Apple subscription was found for this Samly account." }
        } catch { message = error.localizedDescription }
    }
}

struct SamlyPlanView: View {
    @ObservedObject var store: SamlySubscriptions
    let onContinue: () -> Void
    let onSetup: () -> Void
    @AppStorage("samlyIntroductionGerman") private var german = false
    private func t(_ en: String, _ de: String) -> String { german ? de : en }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Label(t("YOUR SAMLY WORKSPACE", "DEIN SAMLY-ARBEITSBEREICH"), systemImage: "leaf").font(.caption.bold()).foregroundStyle(SamlyStyle.teal)
                    Text(store.status?.unlimited == true ? t("You're all set.", "Alles bereit.") : t("Start small. Grow when you're ready.", "Klein anfangen. In Ruhe wachsen."))
                        .font(.system(.largeTitle, design: .rounded, weight: .bold))
                    Text(t("Invoices, receipts and your numbers in one calm place. Choose what works for you.", "Rechnungen, Belege und deine Zahlen an einem ruhigen Ort. Wähle, was zu dir passt."))
                        .foregroundStyle(.secondary)
                    VStack(alignment: .leading, spacing: 14) {
                        HStack { Text("Samly Free").font(.title2.bold()); Spacer(); Text(t("No time limit", "Ohne Zeitlimit")).font(.caption.bold()) }
                        Text(t("10 customers · 10 issued invoices · 10 receipts. No card required. Your existing records stay readable and exportable.", "10 Kunden · 10 ausgestellte Rechnungen · 10 Belege. Keine Karte nötig. Bestehende Daten bleiben lesbar und exportierbar."))
                        if let usage = store.status?.usage, store.status?.unlimited == false {
                            HStack { counter(t("Customers", "Kunden"), usage.customers); counter(t("Invoices", "Rechnungen"), usage.invoices); counter(t("Receipts", "Belege"), usage.receipts) }
                        }
                        Button(action: store.status == nil ? onSetup : onContinue) {
                            Text(store.status == nil ? t("Finish company setup", "Unternehmen fertig einrichten") : t("Continue to workspace", "Zum Arbeitsbereich"))
                                .frame(maxWidth: .infinity).padding(14).background(SamlyStyle.mint, in: RoundedRectangle(cornerRadius: 13))
                        }.buttonStyle(.plain).font(.body.weight(.semibold))
                    }.padding(20).background(.white, in: RoundedRectangle(cornerRadius: 22))
                    VStack(alignment: .leading, spacing: 14) {
                        Text("Samly Plus").font(.title2.bold())
                        Text(t("Keep creating customers, invoices and receipts beyond the free allowance, with the same reports and exports.", "Erstelle Kunden, Rechnungen und Belege über das kostenlose Kontingent hinaus – mit denselben Berichten und Exporten."))
                        if store.status?.unlimited == true {
                            Label(t("Your paid, lifetime or complimentary access is active.", "Dein bezahlter, lebenslanger oder geschenkter Zugang ist aktiv."), systemImage: "checkmark.seal.fill").foregroundStyle(SamlyStyle.teal)
                        } else {
                            Text(store.product.map { "\($0.displayPrice) / " + t("month", "Monat") } ?? t("US$9.99 / month · local price shown by Apple", "US$9,99 / Monat · lokaler Preis laut Apple"))
                                .font(.system(.title, design: .rounded, weight: .bold))
                            Button { Task { await store.purchase() } } label: {
                                HStack { Spacer(); if store.busy { ProgressView().tint(.white) }; Text(t("Upgrade with Apple", "Mit Apple upgraden")); Spacer() }
                                    .padding(16).background(SamlyStyle.teal, in: RoundedRectangle(cornerRadius: 14)).foregroundStyle(.white)
                            }.buttonStyle(.plain).disabled(store.busy || store.product == nil || store.status?.ready != true)
                            Text(t("Monthly subscription. Payment is charged to your Apple Account. Renews automatically unless cancelled at least 24 hours before the current period ends. Manage or cancel in your Apple subscription settings.", "Monatliches Abo. Zahlung über dein Apple-Konto. Automatische Verlängerung, sofern du nicht mindestens 24 Stunden vor Periodenende kündigst. Verwaltung und Kündigung in deinen Apple-Abo-Einstellungen."))
                                .font(.footnote).foregroundStyle(.secondary)
                            if store.product == nil || store.status?.ready != true {
                                Text(t("The Apple upgrade is currently unavailable. You can continue free and try again later.", "Das Apple-Upgrade ist derzeit nicht verfügbar. Du kannst kostenlos fortfahren und es später erneut versuchen."))
                                    .font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                    }.padding(20).background(.white, in: RoundedRectangle(cornerRadius: 22))
                    if !store.message.isEmpty { Text(store.message).font(.subheadline).accessibilityLabel(store.message) }
                    HStack {
                        Button(t("Restore purchases", "Käufe wiederherstellen")) { Task { await store.restore() } }.disabled(store.busy)
                        Spacer()
                        Button(t("Refresh", "Aktualisieren")) { Task { await store.reload() } }.disabled(store.busy)
                    }.font(.subheadline).frame(minHeight: 44)
                    Link(t("Manage Apple subscription", "Apple-Abo verwalten"), destination: URL(string: "https://apps.apple.com/account/subscriptions")!).font(.subheadline)
                    HStack { Link(t("Terms", "Bedingungen"), destination: URL(string: "https://samly.cc/samly/legal?document=terms")!); Link(t("Privacy", "Datenschutz"), destination: URL(string: "https://samly.cc/samly/privacy")!); Link("EULA", destination: URL(string: "https://samly.cc/samly/legal?document=eula")!) }.font(.footnote)
                    Text("Samly · IACy International FZCO").font(.footnote).foregroundStyle(.secondary)
                }.padding(24).frame(maxWidth: 650)
            }.frame(maxWidth: .infinity).background(SamlyStyle.canvas)
                .navigationTitle(t("Your plan", "Dein Plan")).navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button(t("Done", "Fertig"), action: onContinue) } }
                .task { await store.reload() }
        }.tint(SamlyStyle.teal).foregroundStyle(SamlyStyle.ink).preferredColorScheme(.light)
    }
    private func counter(_ label: String, _ used: Int) -> some View {
        VStack(alignment: .leading) { Text("\(used)/10").font(.headline).monospacedDigit(); Text(label).font(.caption) }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct SamlyDeletionView: View {
    let workspace: Workspace
    @State private var confirmation = ""
    @State private var message = ""
    @State private var busy = false
    @State private var submitted = false
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            Form {
                Section("Delete your Samly account") {
                    Text("Request deletion of your account and associated personal data. This is a deletion request, not a subscription cancellation.")
                    Text("IACy International FZCO will process the request within 30 days. Financial records that must be retained by law may be kept for the required retention period. We will explain any retained records during processing.").font(.footnote)
                    Link("Manage or cancel Apple subscription", destination: URL(string:"https://apps.apple.com/account/subscriptions")!)
                    Text("Deleting your Samly account does not cancel an Apple subscription. Cancel it in your Apple subscription settings to stop renewal.").font(.footnote)
                }
                Section("Confirm your request") {
                    TextField("Type DELETE", text: $confirmation).textInputAutocapitalization(.characters).autocorrectionDisabled()
                    Button(role: .destructive) { Task { await submit() } } label: { Text(busy ? "Submitting…" : "Request account deletion") }
                        .disabled(confirmation != "DELETE" || busy || submitted)
                    if !message.isEmpty { Text(message).font(.footnote) }
                }
                Section { Link("Privacy policy", destination: URL(string:"https://samly.cc/samly/privacy")!); Link("Contact admin@iacy.com", destination:URL(string:"mailto:admin@iacy.com")!) }
            }.scrollContentBackground(.hidden).background(SamlyStyle.canvas)
                .navigationTitle("Account deletion").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement:.confirmationAction) { Button("Done") { dismiss() } } }
        }.tint(SamlyStyle.teal)
    }
    private func submit() async {
        busy = true; defer { busy = false }
        do {
            guard let scriptURL = Bundle.main.url(forResource:"SamlyDeletion",withExtension:"js") else { throw NSError(domain:"Samly",code:1,userInfo:[NSLocalizedDescriptionKey:"Please contact admin@iacy.com to complete your deletion request."]) }
            let script = try String(contentsOf:scriptURL,encoding:.utf8)
            guard let result = try await workspace.web.callAsyncJavaScript(script, arguments:[:], in:nil, contentWorld:.page) as? [String:Any] else { throw NSError(domain:"Samly",code:1) }
            if let error = result["error"] as? String { message = error; return }
            submitted = true
            message = "Your deletion request has been submitted. Please export any records you need and cancel your Apple subscription. Processing is due within 30 days."
        } catch { message = "The request could not be submitted. Please try again or contact admin@iacy.com." }
    }
}
