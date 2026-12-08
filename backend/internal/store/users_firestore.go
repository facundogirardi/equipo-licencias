package store

import (
	"context"
	"strings"

	"cloud.google.com/go/firestore"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"equipo-licencias/internal/model"
)

const colUsers = "users"

func userKey(username string) string { return strings.ToLower(strings.TrimSpace(username)) }

func (s *FirestoreStore) ListUsers(ctx context.Context) ([]model.User, error) {
	return listAll(ctx, s.c, colUsers, func(u *model.User, id string) { u.Username = id })
}

func (s *FirestoreStore) GetUser(ctx context.Context, username string) (model.User, error) {
	key := userKey(username)
	if key == "" {
		return model.User{}, ErrNotFound
	}
	d, err := s.c.Collection(colUsers).Doc(key).Get(ctx)
	if isNotFound(err) {
		return model.User{}, ErrNotFound
	}
	if err != nil {
		return model.User{}, err
	}
	var u model.User
	if err := d.DataTo(&u); err != nil {
		return model.User{}, err
	}
	u.Username = key
	return u, nil
}

func (s *FirestoreStore) CreateUser(ctx context.Context, u model.User) error {
	_, err := s.c.Collection(colUsers).Doc(userKey(u.Username)).Create(ctx, u)
	if status.Code(err) == codes.AlreadyExists {
		return ErrExists
	}
	return err
}

func (s *FirestoreStore) UpdateUser(ctx context.Context, u model.User) error {
	ref := s.c.Collection(colUsers).Doc(userKey(u.Username))
	return s.c.RunTransaction(ctx, func(ctx context.Context, tx *firestore.Transaction) error {
		if _, err := tx.Get(ref); err != nil {
			if isNotFound(err) {
				return ErrNotFound
			}
			return err
		}
		return tx.Set(ref, u)
	})
}

func (s *FirestoreStore) DeleteUser(ctx context.Context, username string) error {
	return s.deleteExisting(ctx, colUsers, userKey(username))
}
