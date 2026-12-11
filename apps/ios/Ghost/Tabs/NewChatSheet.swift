import GhostMarks
import GhostWire
import SwiftUI

/// Starts work: what should happen, where, with which agent, and whether it is a task on its own
/// branch, reviewed when done, started now or tonight.
struct NewChatSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.style) private var style
    @Environment(\.dismiss) private var dismiss
    var projectId: String?
    /// Opened from Tonight: a task, queued for the night.
    var tonight = false
    let opened: (ChatRoute) -> Void

    @State private var text = ""
    @State private var photos: [PickedPhoto] = []
    @State private var picking = false
    @State private var shooting = false
    @State private var folderId: String?
    @State private var agentId: String?
    @State private var ownBranch = false
    @State private var review = true
    @State private var later = false
    @State private var access = "auto_edit"
    @State private var busy = false
    @State private var failure: String?
    @State private var queuedWords: String?
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            if let computer = model.selected, let overview = computer.overview {
                form(computer, overview)
            } else {
                EmptyState(
                    drawing: .devices, title: "Waiting for your computer",
                    line: "New work starts once it is connected.")
                    .frame(maxHeight: .infinity)
            }
        }
        .onAppear {
            if tonight {
                ownBranch = true
                later = true
            }
        }
    }

    /// A task always has its own branch; tonight is when it starts.
    private var asTask: Bool { ownBranch }

    private func form(_ computer: ComputerStore, _ overview: Overview) -> some View {
        let folders = overview.projects.flatMap { project in
            project.folders.map { (project: project, folder: $0) }
        }
        let chosenFolder =
            folderId ?? folders.first(where: { $0.project.id == projectId })?.folder.id
            ?? folders.first?.folder.id
        let project = folders.first { $0.folder.id == chosenFolder }?.project
        let usual = project?.defaultAgent ?? overview.defaultAgent
        let agent = agentId ?? usual
        let reviewer = overview.agents.first { $0.available && $0.id != agent }
        let empty = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 0) {
                    TextField("What should happen?", text: $text, axis: .vertical)
                        .ghostFont(.ui(18, relativeTo: .body))
                        .foregroundStyle(style.fg1)
                        .lineLimit(4...12)
                        .focused($focused)
                        .padding(16)
                    if !photos.isEmpty {
                        PhotoStrip(photos: $photos).padding(.bottom, 10)
                    }
                    if computer.offersPhotos {
                        HStack {
                            PhotoButton(picking: $picking, shooting: $shooting) { photos.append($0) }
                                .disabled(photos.count >= photoLimit)
                            Spacer()
                        }
                        .padding([.horizontal, .bottom], 10)
                    }
                }
                .background(style.card, in: .rect(cornerRadius: 18))
                field("Project") {
                    Menu {
                        ForEach(folders, id: \.folder.id) { entry in
                            Button(label(entry.project, entry.folder)) { folderId = entry.folder.id }
                        }
                    } label: {
                        HStack {
                            Image(systemName: "folder")
                            Text(
                                folders.first { $0.folder.id == chosenFolder }.map { label($0.project, $0.folder) }
                                    ?? "Choose")
                            Spacer()
                            Image(systemName: "chevron.up.chevron.down").font(.caption)
                        }
                        .ghostFont(.ui(15))
                        .foregroundStyle(style.fg1)
                        .padding(14)
                        .frame(minHeight: 44)
                        .background(style.card, in: .rect(cornerRadius: 14))
                    }
                }
                field("Agent") {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(overview.agents.filter(\.available)) { choice in
                                let chosen = agent == choice.id
                                Button {
                                    agentId = choice.id
                                } label: {
                                    HStack(spacing: 8) {
                                        AgentMark(agent: choice.id, size: 22)
                                        Text(choice.name + (choice.id == usual ? " (usual)" : ""))
                                            .ghostFont(.ui(14, weight: .medium))
                                    }
                                    .foregroundStyle(chosen ? style.fg1 : style.fg2)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                }
                                .buttonStyle(.glassProminent)
                                // The agent chosen is a selection, not the action (Start is): the
                                // ink's selected strength and a ring in the colorway's colour.
                                .tint(chosen ? style.selected : style.control)
                                .overlay {
                                    if chosen { Capsule().strokeBorder(style.accent, lineWidth: 1.5) }
                                }
                                .accessibilityAddTraits(chosen ? .isSelected : [])
                            }
                        }
                    }
                }
                if computer.offersTasks {
                    VStack(spacing: 0) {
                        Toggle(isOn: $ownBranch.animation(.snappy)) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Own branch").ghostFont(.rowTitle).foregroundStyle(style.fg1)
                                Text("A task in a worktree of its own, so your checkout stays as it is.")
                                    .ghostFont(.meta).foregroundStyle(style.fg3)
                            }
                        }
                        .padding(14)
                        if asTask {
                            Divider().padding(.leading, 14)
                            Toggle(isOn: $review) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Review when done").ghostFont(.rowTitle).foregroundStyle(style.fg1)
                                    Text(
                                        reviewer.map { "\($0.name) reads the change and says what it finds." }
                                            ?? "Another agent reads the change and says what it finds."
                                    )
                                    .ghostFont(.meta).foregroundStyle(style.fg3)
                                }
                            }
                            .padding(14)
                            Divider().padding(.leading, 14)
                            HStack {
                                Text("When").ghostFont(.rowTitle).foregroundStyle(style.fg1)
                                Spacer()
                                Picker("When", selection: $later.animation(.snappy)) {
                                    Text("Now").tag(false)
                                    Text("Tonight").tag(true)
                                }
                                .pickerStyle(.segmented)
                                .fixedSize()
                            }
                            .padding(14)
                            Divider().padding(.leading, 14)
                            HStack {
                                Text("Access").ghostFont(.rowTitle).foregroundStyle(style.fg1)
                                Spacer()
                                Picker("Access", selection: $access) {
                                    Text("Ask first").tag("ask")
                                    Text("Edit files").tag("auto_edit")
                                    Text("Full access").tag("full_auto")
                                }
                                .pickerStyle(.menu)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 6)
                            if later {
                                Text(
                                    "Ghost starts it between 1 and 6 in the morning on \(computer.hostName)'s clock. The computer must be awake."
                                )
                                .ghostFont(.meta)
                                .foregroundStyle(style.fg3)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding([.horizontal, .bottom], 14)
                            }
                        }
                    }
                    .tint(style.primary)
                    .background(style.card, in: .rect(cornerRadius: 18))
                }
                if let failure {
                    Text(failure).ghostFont(.meta).foregroundStyle(style.red)
                }
            }
            .padding(20)
        }
        .background(style.pane.ignoresSafeArea())
        .photoSources($photos, picking: $picking, shooting: $shooting)
        .navigationTitle(tonight ? "Queue a task" : "New work")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Cancel", systemImage: "xmark") { dismiss() }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button {
                    Task {
                        await start(
                            computer, folder: chosenFolder, projectId: project?.id,
                            agent: agentId == usual ? nil : agentId)
                    }
                } label: {
                    if busy {
                        ProgressView().tint(style.onPrimary)
                    } else {
                        Text(asTask && later ? "Queue" : "Start").foregroundStyle(style.onPrimary)
                    }
                }
                .buttonStyle(.glassProminent)
                .tint(style.primary)
                .disabled(busy || chosenFolder == nil || empty)
                .accessibilityLabel(asTask && later ? "Queue for tonight" : "Start")
            }
        }
        .alert("Queued for tonight", isPresented: .constant(queuedWords != nil)) {
            Button("Done") {
                queuedWords = nil
                dismiss()
            }
        } message: {
            Text(queuedWords ?? "")
        }
        .onAppear { focused = true }
        .onChange(of: ownBranch) { _, own in
            if !own { later = false }
        }
        .sensoryFeedback(.success, trigger: queuedWords) { _, new in new != nil }
    }

    private func field(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).ghostFont(.meta).foregroundStyle(style.fg3)
            content()
        }
    }

    private func label(_ project: ProjectSummary, _ folder: ProjectFolder) -> String {
        project.name == folder.displayName ? project.name : "\(project.name) · \(folder.displayName)"
    }

    private func start(_ computer: ComputerStore, folder: String?, projectId: String?, agent: String?) async {
        guard let folder else { return }
        busy = true
        defer { busy = false }
        let goal = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let tooMany = PickedPhoto.overBudget(photos) {
            failure = tooMany
            return
        }
        do {
            if asTask {
                let started = try await computer.startTask(
                    goal: goal, projectId: projectId, agentId: agent, review: review, tonight: later,
                    access: access, photos: photos)
                if let chatId = started.chatId {
                    dismiss()
                    opened(ChatRoute(hostId: computer.hostId, chatId: chatId))
                } else if tonight {
                    // Opened from Tonight: the list there shows it.
                    dismiss()
                } else {
                    queuedWords = "It starts tonight. Tonight lists it, and you can cancel it there until it starts."
                }
            } else {
                let made = try await computer.create(folderId: folder, agentId: agent, text: goal, photos: photos)
                dismiss()
                opened(ChatRoute(hostId: computer.hostId, chatId: made.chatId))
                // The chat exists without its first message: it opens with the words back in the box.
                if let unsent = made.unsent { computer.unsent = (made.chatId, goal, unsent) }
            }
        } catch {
            failure = (error as? LocalizedError)?.errorDescription ?? "It did not start."
        }
    }
}
