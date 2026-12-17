import SwiftUI

struct SamlyWelcomeView: View {
    let isReturning: Bool
    let onContinue: (String) -> Void
    @AppStorage("samlyIntroductionGerman") private var german = false
    var body: some View {
        GeometryReader { geometry in
            ScrollView {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 48) {
                        illustration.frame(width: 280)
                        introduction.frame(width: 360)
                    }.frame(minHeight: max(0, geometry.size.height - 48))
                    VStack(spacing: 22) { illustration.frame(height: 180); introduction }.padding(.vertical, 20)
                }.padding(.horizontal, 28).frame(maxWidth: .infinity)
            }.background(SamlyStyle.canvas)
        }
    }
    private var illustration: some View {
        Image("SamlyLogo").resizable().scaledToFit()
            .padding(22).background(.white, in: RoundedRectangle(cornerRadius: 40))
            .rotationEffect(.degrees(-3)).accessibilityLabel("Samly, your friendly paperwork companion")
    }
    private var introduction: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack {
                Label(german ? "WENIGER PAPIERKRAM" : "A LITTLE LESS PAPERWORK", systemImage: "leaf")
                    .font(.caption.weight(.semibold)).foregroundStyle(SamlyStyle.teal)
                Spacer()
                Button(german ? "EN" : "DE") { german.toggle() }.font(.subheadline.weight(.semibold)).frame(minWidth: 44, minHeight: 44)
            }
            Text(german ? "Mehr Zeit für\ndie guten Dinge." : "More time for\nthe good stuff.")
                .font(.system(.largeTitle, design: .rounded, weight: .bold)).fixedSize(horizontal: false, vertical: true)
            Text(german ? "Rechnungen, Belege und deine Zahlen. Kostenlos starten mit 10 Kunden, 10 ausgestellten Rechnungen und 10 Belegen. Bei Bedarf upgraden." : "Your invoices, receipts and numbers. Start free with 10 customers, 10 issued invoices and 10 receipts. Upgrade when you need more.")
                .font(.body).foregroundStyle(SamlyStyle.ink.opacity(0.75)).fixedSize(horizontal: false, vertical: true)
            VStack(alignment: .leading, spacing: 13) {
                benefit("doc.text", german ? "Rechnungen im Griff" : "Invoices under control")
                benefit("camera.viewfinder", german ? "Ein Zuhause für deine Belege" : "A home for your receipts")
                benefit("chart.bar", german ? "Ein klarer Blick auf deine Zahlen" : "A clearer view of your numbers")
            }.padding(18).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 20))
            VStack(spacing: 10) {
                Button { onContinue(isReturning ? "/dashboard" : "/samly/signup") } label: {
                    HStack { Spacer(); Text(isReturning ? (german ? "Zum Arbeitsbereich" : "Back to workspace") : (german ? "Loslegen" : "Get started")); Image(systemName: "arrow.right"); Spacer() }
                        .font(.body.weight(.semibold)).padding(16).background(SamlyStyle.teal, in: RoundedRectangle(cornerRadius: 16)).foregroundStyle(.white)
                }.buttonStyle(.plain)
                if !isReturning {
                    Button(german ? "Ich habe ein Konto · Anmelden" : "Already have an account? Sign in") { onContinue("/samly/login") }
                        .font(.subheadline.weight(.semibold)).frame(minHeight: 44).frame(maxWidth: .infinity)
                }
            }
        }.foregroundStyle(SamlyStyle.ink).tint(SamlyStyle.teal)
    }
    private func benefit(_ symbol: String, _ text: String) -> some View {
        Label(text, systemImage: symbol).font(.subheadline).foregroundStyle(SamlyStyle.ink)
    }
}

struct SamlyAboutView: View {
    let onWelcome: () -> Void
    let onOpen: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @AppStorage("samlyIntroductionGerman") private var german = false
    private var version: String {
        let info = Bundle.main.infoDictionary ?? [:]
        return "\(info["CFBundleShortVersionString"] as? String ?? "") (\(info["CFBundleVersion"] as? String ?? ""))"
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    HStack(spacing: 20) {
                        Image("SamlyLogo").resizable().scaledToFit().frame(width: 96, height: 96)
                        VStack(alignment: .leading, spacing: 5) {
                            Text("Samly").font(.system(.largeTitle, design: .rounded, weight: .bold))
                            Text(german ? "Steuern einfacher machen." : "Taxes made simpler.").font(.subheadline)
                            Text("Version \(version)").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Text(german ? "Belege sind klein. Steuerregeln eher nicht. Samly hilft dir, Rechnungen, Belege und Buchhaltung an einem Ort zu organisieren – damit du mehr Zeit für die guten Dinge hast." : "Receipts are tiny. Tax rules are not. Samly helps you organise invoices, receipts and bookkeeping in one place, so you have more time for the good stuff.")
                        .font(.body).fixedSize(horizontal: false, vertical: true)
                    VStack(alignment: .leading, spacing: 0) {
                        action(german ? "Willkommen noch einmal ansehen" : "Show welcome again", icon: "sparkles", perform: onWelcome)
                        Divider()
                        action(german ? "Gespräch buchen" : "Book a call", icon: "calendar") { onOpen("/schedule") }
                        Divider()
                        Link(destination: URL(string: "mailto:admin@iacy.com")!) { Label(german ? "Hilfe · admin@iacy.com" : "Help · admin@iacy.com", systemImage: "envelope").frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 16) }
                    }.padding(.horizontal, 18).background(.white, in: RoundedRectangle(cornerRadius: 20))
                    Text(german ? "Rechtliches & Datenschutz" : "Legal & privacy").font(.system(.title3, design: .rounded, weight: .semibold))
                    VStack(alignment: .leading, spacing: 0) {
                        action(german ? "Impressum" : "Legal notice", icon: "building.2") { onOpen("/samly/legal?document=notice") }
                        Divider()
                        action(german ? "Datenschutz" : "Privacy policy", icon: "hand.raised") { onOpen("/samly/legal?document=privacy") }
                        Divider()
                        action(german ? "Nutzungsbedingungen" : "Terms of service", icon: "doc.text") { onOpen("/samly/legal?document=terms") }
                        Divider()
                        action("EULA", icon: "doc.plaintext") { onOpen("/samly/legal?document=eula") }
                        Divider()
                        action(german ? "Steuern & Buchhaltung" : "Tax & accounting notice", icon: "info.circle") { onOpen("/samly/legal?document=tax") }
                    }.padding(.horizontal, 18).background(.white, in: RoundedRectangle(cornerRadius: 20))
                    Text("IACy International FZCO").font(.footnote.weight(.medium))
                    Button(german ? "Switch to English" : "Auf Deutsch anzeigen") { german.toggle() }.font(.subheadline).frame(minHeight: 44)
                }.padding(24).frame(maxWidth: 620)
            }.frame(maxWidth: .infinity).background(SamlyStyle.canvas)
                .navigationTitle(german ? "Über Samly" : "About Samly").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button(german ? "Fertig" : "Done") { dismiss() } } }
        }.tint(SamlyStyle.teal).foregroundStyle(SamlyStyle.ink).preferredColorScheme(.light)
    }
    private func action(_ title: String, icon: String, perform: @escaping () -> Void) -> some View {
        Button(action: perform) { HStack { Label(title, systemImage: icon); Spacer(); Image(systemName: "chevron.right").font(.caption) }.padding(.vertical, 16).contentShape(Rectangle()) }.buttonStyle(.plain)
    }
}
