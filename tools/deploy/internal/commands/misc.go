package commands

import (
	"fmt"
	"os"
	"os/exec"
	"slices"
	"strings"
	"time"

	"deploy/internal/backup"
	"deploy/internal/interrupt"
	"deploy/internal/pgweb"
	"deploy/internal/stack"
	"deploy/internal/status"
	"deploy/internal/ui"
)

/*===== Status =====*/

// Status shows the containers, disk, Docker's disk use, the backups and the status lines.
func (t *Tool) Status(args []string) error {
	if err := noArgs("status", args); err != nil {
		return err
	}
	if err := t.requireSetUp(); err != nil {
		return err
	}
	ui.Step("Containers")
	_ = t.S.Run("ps", "-a", "--format", "table {{.Service}}\t{{.State}}\t{{.Status}}")
	ui.Step("Disk")
	df := exec.Command("df", "-h", t.P.Root)
	df.Stdout, df.Stderr = ui.Out, ui.Err
	_ = df.Run()
	system := stack.Docker(nil, "system", "df")
	system.Stdout, system.Stderr = ui.Out, ui.Err
	_ = system.Run()
	ui.Step("Backups")
	dir := backup.Dir(t.P)
	ui.Info("%s: %d files, %s", dir, len(backup.List(dir)), backup.Size(backup.DirSize(dir)))
	ui.Step("Status")
	for _, line := range status.Lines(t.P, t.S, t.Env) {
		ui.Info("  %s", line)
	}
	return nil
}

/*===== Logs =====*/

// Logs follows a service's last 200 log lines until Ctrl-C.
func (t *Tool) Logs(args []string) error {
	if err := t.requireSetUp(); err != nil {
		return err
	}
	if len(args) > 1 {
		return ui.Usage("logs takes one service (see deploy/deploy.sh help)")
	}
	service := ""
	if len(args) == 1 {
		service = args[0]
	} else {
		n, err := ui.Choose("Which service?", stack.Services)
		if err != nil {
			return err
		}
		service = stack.Services[n]
	}
	if !slices.Contains(stack.Services, service) {
		return ui.Fail("No service %q: one of %s.", service, join(stack.Services))
	}
	ui.Info("%s", ui.Dim(fmt.Sprintf("Following %s; Ctrl-C to stop.", service)))
	_ = t.S.Run("logs", "-f", "--tail", "200", service)
	return interrupt.Check(nil)
}

/*===== Make Admin =====*/

// minAdminPassword is Better-Auth's shortest password (its minPasswordLength default): a shorter one would make an
// account that can't sign in.
const minAdminPassword = 8

// Admin makes an account an admin through the seed in the app's image (`src/db/seed-admin.ts`, built into
// `deploy/seed-admin.mjs`): it creates the account (named "Admin") when there's none with the email, and gives it the
// admin role either way. Sign-up is off on the site, so this is how the first account comes to exist.
//
// The password is asked on a terminal, twice and hidden; without one it comes from SEED_ADMIN_PASSWORD in the tool's
// environment. It reaches the container through the environment, never the command line, so it doesn't show in `ps`.
// An account that already exists keeps its password: the seed only promotes it.
func (t *Tool) Admin(args []string) error {
	if err := t.requireSetUp(); err != nil {
		return err
	}
	if len(args) > 1 {
		return ui.Usage("admin takes one email (see deploy/deploy.sh help)")
	}
	email := ""
	if len(args) == 1 {
		email = args[0]
	} else {
		var err error
		if email, err = ui.Ask("Email of the account", "", "the email"); err != nil {
			return err
		}
	}
	if !strings.Contains(email, "@") {
		return ui.Fail("%q isn't an email address.", email)
	}
	password, err := adminPassword()
	if err != nil {
		return err
	}

	// A one-off container of the app's service: its image, its settings and the network it reaches the database on.
	// `-e NAME` without a value hands the variable over from this process's environment.
	cmd := t.S.Command([]string{"SEED_ADMIN_EMAIL=" + email, "SEED_ADMIN_PASSWORD=" + password},
		"run", "--rm", "--no-deps", "-T", "-e", "SEED_ADMIN_EMAIL", "-e", "SEED_ADMIN_PASSWORD", "app",
		"node", "deploy/seed-admin.mjs")
	cmd.Stdout, cmd.Stderr = ui.Out, ui.Err
	if err := cmd.Run(); err != nil {
		return interrupt.Check(ui.Fail("Making the admin failed (see above). Is the stack running? deploy/deploy.sh status"))
	}
	ui.OK("%s is an admin.", email)
	return nil
}

// adminPassword asks for the new account's password twice, until both match and it's long enough; without a terminal
// it's SEED_ADMIN_PASSWORD from the environment.
func adminPassword() (string, error) {
	if !ui.Interactive {
		password := os.Getenv("SEED_ADMIN_PASSWORD")
		if len(password) < minAdminPassword {
			return "", ui.Fail("Without a terminal, set SEED_ADMIN_PASSWORD (%d characters or more) in the environment.",
				minAdminPassword)
		}
		return password, nil
	}
	ui.Info("The password is only used when the account is new; an existing account keeps its own.")
	for {
		password, err := ui.AskSecret(fmt.Sprintf("Password (%d characters or more)", minAdminPassword))
		if err != nil {
			return "", err
		}
		if len(password) < minAdminPassword {
			ui.Warn("That's shorter than %d characters.", minAdminPassword)
			continue
		}
		again, err := ui.AskSecret("The same password again")
		if err != nil {
			return "", err
		}
		if again != password {
			ui.Warn("The two don't match. Again.")
			continue
		}
		return password, nil
	}
}

/*===== Seed =====*/

// seedParts are the content Seed can load, each from its seed bundled into the app's image (the Dockerfile's esbuild
// step, `deploy/seed-<part>.mjs`). There are none yet. A part takes its own options after its name, needs a check in
// checkSeed, a line in the help text, and must be safe to run twice (deploy steps rerun a stopped command).
var seedParts = []string{}

// Seed loads a server's content from the seeds bundled into the app's image. The command stays while there's no part,
// since deploy steps run their seeds through it (stepCommands); the first part makes it do something.
func (t *Tool) Seed(args []string) error {
	if err := t.requireSetUp(); err != nil {
		return err
	}
	if len(seedParts) == 0 {
		ui.Info("There's nothing to seed yet: the app's image holds no seed parts.")
		return nil
	}
	if err := checkSeed(args); err != nil {
		return err
	}
	// One case per part, running its seed in a one-off container of the app's service:
	// case "topology": return t.S.Run("run", "--rm", "--no-deps", "-T", "app", "node", "deploy/seed-topology.mjs")
	switch args[0] {
	}
	return nil
}

// checkSeed checks a seed command line without running anything. Deploy steps are checked with it before the build,
// so a step the new tool can't run stops the update while the old app still serves.
func checkSeed(args []string) error {
	if len(args) == 0 {
		return ui.Usage("seed needs a part (see deploy/deploy.sh help)")
	}
	if !slices.Contains(seedParts, args[0]) {
		return ui.Usage("Unknown seed part: %s (there are none yet)", args[0])
	}
	return nil
}

/*===== Database Browser =====*/

// Pgweb opens, closes or reports on the database browser. Without a subcommand, on a terminal, it offers what fits:
// closing an open one, or opening one for 1, 4 or 24 hours.
func (t *Tool) Pgweb(args []string) error {
	if err := t.requireSetUp(); err != nil {
		return err
	}
	if len(args) == 0 {
		if !ui.Interactive {
			pgweb.Status(t.S)
			return nil
		}
		return t.pgwebMenu()
	}
	switch sub, rest := args[0], args[1:]; sub {
	case "open":
		d, dump := pgweb.Max, true
		for i := 0; i < len(rest); i++ {
			switch rest[i] {
			case "--for":
				if i+1 >= len(rest) {
					return ui.Usage("--for needs a time, like 30m, 4h or 24h.")
				}
				i++
				var err error
				if d, err = pgweb.ParseDuration(rest[i]); err != nil {
					return ui.Usage("%s", err.Error())
				}
			case "--no-backup":
				dump = false
			default:
				return ui.Usage("Unknown pgweb open option: %s (see deploy/deploy.sh help)", rest[i])
			}
		}
		if err := stack.RequireTools(); err != nil {
			return err
		}
		return pgweb.Open(t.P, t.S, d, dump)
	case "close":
		if err := noArgs("pgweb close", rest); err != nil {
			return err
		}
		return pgweb.Close(t.S)
	case "status":
		if err := noArgs("pgweb status", rest); err != nil {
			return err
		}
		pgweb.Status(t.S)
		return nil
	default:
		return ui.Usage("Unknown pgweb command: %s (open, close or status)", sub)
	}
}

func (t *Tool) pgwebMenu() error {
	if b := pgweb.Find(t.S); b != nil && !b.Overdue() {
		pgweb.Status(t.S)
		n, err := ui.Choose("Database browser:", []string{"Close it now", "Open a new one (a new sign-in)", "Back"})
		if err != nil || n == 2 {
			return err
		}
		if n == 0 {
			return pgweb.Close(t.S)
		}
	}
	ui.Info("A database browser with full read and write access, through an SSH tunnel. It closes itself on time.")
	hours := []time.Duration{time.Hour, 4 * time.Hour, 24 * time.Hour}
	n, err := ui.Choose("Open it for how long?", []string{"1 hour", "4 hours", "24 hours"})
	if err != nil {
		return err
	}
	return pgweb.Open(t.P, t.S, hours[n], true)
}
