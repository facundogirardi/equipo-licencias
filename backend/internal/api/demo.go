package api

import (
	"context"
	"log/slog"
	"time"

	"equipo-licencias/internal/model"
	"equipo-licencias/internal/store"
)

const (
	DemoUsername = "demo"
	DemoPassword = "Invitado-2026-Libre!"
)

// SeedDemo carga un usuario invitado y personas ficticias si el almacén está vacío.
func SeedDemo(ctx context.Context, st store.Store) error {
	users, err := st.ListUsers(ctx)
	if err != nil || len(users) > 0 {
		return err
	}
	if err := st.CreateUser(ctx, model.User{
		Username:     DemoUsername,
		Name:         "Invitado Demo",
		Role:         model.RoleAdmin,
		PasswordHash: hashPassword(DemoPassword),
		MustChange:   false,
		CreatedAt:    time.Now().UTC(),
	}); err != nil {
		return err
	}
	now := time.Now().UTC()
	_, _ = st.CreatePerson(ctx, model.Person{Name: "Ana Demo", Email: "ana.demo@ejemplo.local", HomeOfficeDays: []int{2, 4}, WorkMode: model.WorkModeStandard, CreatedAt: now})
	_, _ = st.CreatePerson(ctx, model.Person{Name: "Martín Demo", Email: "martin.demo@ejemplo.local", HomeOfficeDays: []int{1, 3}, WorkMode: model.WorkModeStandard, CreatedAt: now})
	_, _ = st.CreatePerson(ctx, model.Person{Name: "Sofía Demo", Email: "sofia.demo@ejemplo.local", HomeOfficeDays: []int{3, 5}, WorkMode: model.WorkModeOneDay, CreatedAt: now})
	slog.Info("datos de demo cargados", "user", DemoUsername)
	return nil
}
