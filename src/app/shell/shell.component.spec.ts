import { waitForAsync, ComponentFixture, TestBed, fakeAsync, tick, discardPeriodicTasks } from '@angular/core/testing';
import { HttpBackend, HttpHeaders, HttpRequest, HttpResponse } from '@angular/common/http';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslateModule } from '@ngx-translate/core';
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { Config, IonicModule } from '@ionic/angular';
import { BehaviorSubject, of } from 'rxjs';

import { AuthenticationService, CoreModule } from '@app/core';
import { UserCorkBoardService } from './user-cork-board/user-cork-board.service';
import { UserRoles } from '@app/modules/user/user';

const userSubject = new BehaviorSubject<any>({ userId: 'u1', userLoginExpires: Date.now() + 600000 });
const impersonatorSubject = new BehaviorSubject<any>(null);
class MockAuthenticationService {
  currentUserSubject = userSubject;
  currentUser = userSubject.asObservable();
  impersonator = impersonatorSubject.asObservable();
  impersonatorValue: any = null;
  getToken = jest.fn(() => 'header.payload.signature');
  getTokenSessionExpires = jest.fn(() => Date.now() + 2 * 60 * 60 * 1000);
  refreshSession = jest.fn(() => of({ user: { userId: 'u1' } }));
  get currentUserValue() {
    return userSubject.getValue();
  }
  signOut = jest.fn();
  stopImpersonation = jest.fn();
}

import { ShellComponent, EXPECTED_API_VERSION } from './shell.component';

@Component({
  template: '',
  standalone: false
})
class MockHomeComponent {}

describe('ShellComponent', () => {
  let component: ShellComponent;
  let fixture: ComponentFixture<ShellComponent>;
  let httpBackendHandle: jest.Mock;

  beforeEach(
    waitForAsync(() => {
      httpBackendHandle = jest.fn(() =>
        of(
          new HttpResponse({
            status: 200,
            headers: new HttpHeaders({
              'Server-Timing': 'app;dur=18.2'
            }),
            body: {
              status: 'ok',
              service: {
                name: 'alpha-followup-api',
                host: 'alpha-followup-api.azurewebsites.net',
                version: '4.0.0',
                environment: 'prod'
              },
              database: {
                name: 'followup_alpha_20260517',
                role: 'alpha'
              },
              profiling: {
                requestProfilingEnabled: true,
                slowRequestMs: 700,
                dbProfilingEnabled: true,
                dbSlowQueryMs: 200,
                databasePingMs: 4.8
              }
            }
          })
        )
      );

      TestBed.configureTestingModule({
        imports: [
          RouterTestingModule.withRoutes([{ path: 'home', component: MockHomeComponent }]),
          TranslateModule.forRoot(),
          IonicModule.forRoot(),
          CoreModule
        ],
        providers: [
          { provide: AuthenticationService, useClass: MockAuthenticationService },
          {
            provide: HttpBackend,
            useValue: {
              handle: httpBackendHandle
            }
          },
          {
            provide: UserCorkBoardService,
            useValue: {
              menuStateBSubject: new BehaviorSubject(false),
              isOpen: false,
              getUserCorkBoardObjectsByUserId: jest.fn(() => of([]))
            }
          },
          {
            provide: Config,
            useValue: {
              getBoolean: jest.fn(() => false),
              getNumber: jest.fn(() => 0)
            }
          }
        ],
        schemas: [CUSTOM_ELEMENTS_SCHEMA],
        declarations: [ShellComponent, MockHomeComponent]
      }).compileComponents();
    })
  );

  beforeEach(() => {
    userSubject.next({ userId: 'u1', userLoginExpires: Date.now() + 600000 });
    fixture = TestBed.createComponent(ShellComponent);
    component = fixture.componentInstance;
    const authenticationService = TestBed.inject(AuthenticationService) as any;
    authenticationService.getTokenSessionExpires.mockClear();
    authenticationService.getTokenSessionExpires.mockReturnValue(Date.now() + 2 * 60 * 60 * 1000);
    authenticationService.refreshSession.mockClear();
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('should expose the current environment version matching the release stamp', () => {
    expect(component.version).toBe('4.12.10');
  });

  it('pins expected API version to 4.12.4 in checking status fallback', () => {
    expect(EXPECTED_API_VERSION).toBe('4.12.4');
    const checking = (component as any).buildCheckingStatus();
    expect(checking.apiVersion).toBe('4.12.4');
  });

  it('loads service status details for the footer card', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(component.serviceStatus.apiName).toBe('alpha-followup-api');
    expect(component.serviceStatus.databaseName).toBe('followup_alpha_20260517');
    expect(component.serviceStatus.health).toBe('ok');
    expect(component.serviceStatus.profilingSummary).toContain('API on');
    expect(component.serviceStatusPanelRendered).toBe(false);
    component.ngOnDestroy();
    discardPeriodicTasks();
  }));

  it('sends the current bearer token with the protected statusz request', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    expect(httpBackendHandle).toHaveBeenCalled();
    const request = httpBackendHandle.mock.calls[0][0] as HttpRequest<unknown>;

    expect(request.url).toContain('statusz');
    expect(request.headers.get('Authorization')).toBe('Bearer header.payload.signature');

    component.ngOnDestroy();
    discardPeriodicTasks();
  }));

  it('extends the idle expiry window on desktop mouse activity', () => {
    const before = Date.now() + 1000;
    userSubject.next({ userId: 'u1', userLoginExpires: before });

    component.onMouseDown();

    expect(userSubject.getValue().userLoginExpires).toBeGreaterThan(Date.now() + 44 * 60 * 1000);
  });

  it('renews an active session when the token enters its final hour', () => {
    const authenticationService = TestBed.inject(AuthenticationService) as any;
    authenticationService.getTokenSessionExpires.mockReturnValue(Date.now() + 30 * 60 * 1000);

    (component as any).refreshSessionIfNeeded();

    expect(authenticationService.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('does not renew a token after the local idle deadline', () => {
    const authenticationService = TestBed.inject(AuthenticationService) as any;
    authenticationService.getTokenSessionExpires.mockReturnValue(Date.now() + 30 * 60 * 1000);
    userSubject.next({ userId: 'u1', userLoginExpires: Date.now() - 1 });

    (component as any).refreshSessionIfNeeded();

    expect(authenticationService.refreshSession).not.toHaveBeenCalled();
  });

  it('adopts activity deadlines written by another browser tab', () => {
    const crossTabUser = { userId: 'u1', userLoginExpires: Date.now() + 45 * 60 * 1000 };

    component.onStorage({ key: 'followup-user', newValue: JSON.stringify(crossTabUser) } as StorageEvent);

    expect(userSubject.getValue()).toEqual(crossTabUser);
  });

  it('never auto-opens the panel for a healthy status', () => {
    const buildCheckingStatus = (component as any).buildCheckingStatus.bind(component);

    component.serviceStatus = {
      ...buildCheckingStatus(),
      health: 'ok',
      healthLabel: 'Healthy'
    };

    (component as any).syncServiceStatusVisibility();

    expect(component.serviceStatusPanelRendered).toBe(false);
    expect(component.serviceStatusPanelVisible).toBe(false);
  });

  it('never auto-opens the panel for a degraded status, regardless of user role or host', () => {
    const buildCheckingStatus = (component as any).buildCheckingStatus.bind(component);

    component.user = { userId: 'user-1', userLevel: UserRoles.user } as any;
    component.serviceStatus = {
      ...buildCheckingStatus(),
      health: 'degraded',
      healthLabel: 'Degraded',
      error: 'Service status unavailable.'
    };

    (component as any).syncServiceStatusVisibility();

    expect(component.serviceStatusPanelRendered).toBe(false);
    expect(component.serviceStatusPanelVisible).toBe(false);
  });

  it('filters and scopes the version change log to markdown-backed versions only', () => {
    expect(component.filteredChangeLogVersions.map(release => release.version)).toEqual([
      '4.12.10',
      '4.12.9',
      '4.12.8',
      '4.12.7',
      '4.12.6',
      '4.12.5',
      '4.12.4',
      '4.12.3',
      '4.12.2',
      '4.12.1',
      '4.12.0',
      '4.11.0',
      '4.10.0',
      '4.0.9',
      '4.0.8',
      '4.0.7',
      '4.0.6',
      '4.0.5',
      '4.0.4',
      '4.0.3',
      '4.0.2',
      '4.0.1',
      '4.0.0',
      '3.10.0-rc3',
      '3.12.0',
      '3.10.0'
    ]);
    expect(component.visibleChangeLogReleases.map(release => release.version)).toEqual([
      '4.12.10',
      '4.12.9',
      '4.12.8',
      '4.12.7',
      '4.12.6',
      '4.12.5',
      '4.12.4',
      '4.12.3',
      '4.12.2',
      '4.12.1',
      '4.12.0',
      '4.11.0',
      '4.10.0',
      '4.0.9',
      '4.0.8',
      '4.0.7',
      '4.0.6',
      '4.0.5',
      '4.0.4',
      '4.0.3',
      '4.0.2',
      '4.0.1',
      '4.0.0',
      '3.10.0-rc3',
      '3.12.0',
      '3.10.0'
    ]);
    expect(component.changeLogSummary).toBe('Showing all 26 recorded releases.');

    component.changeLogVersionQuery = 'rc3';
    expect(component.filteredChangeLogVersions.map(release => release.version)).toEqual(['3.10.0-rc3']);

    component.selectChangeLogVersion('3.10.0-rc3');
    expect(component.visibleChangeLogReleases.map(release => release.version)).toEqual(['3.10.0-rc3']);
    expect(component.changeLogSummary).toBe('Showing 1 recorded release for v3.10.0-rc3.');

    component.selectChangeLogVersion('3.10.0-rc3');
    expect(component.selectedChangeLogVersion).toBe('');
    expect(component.visibleChangeLogReleases.map(release => release.version)).toEqual([
      '4.12.10',
      '4.12.9',
      '4.12.8',
      '4.12.7',
      '4.12.6',
      '4.12.5',
      '4.12.4',
      '4.12.3',
      '4.12.2',
      '4.12.1',
      '4.12.0',
      '4.11.0',
      '4.10.0',
      '4.0.9',
      '4.0.8',
      '4.0.7',
      '4.0.6',
      '4.0.5',
      '4.0.4',
      '4.0.3',
      '4.0.2',
      '4.0.1',
      '4.0.0',
      '3.10.0-rc3',
      '3.12.0',
      '3.10.0'
    ]);
  });

  it('keeps a pinned status panel open across status refreshes, healthy or degraded', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    component.serviceStatusPanelPinned = true;
    component.serviceStatus = {
      ...component.serviceStatus,
      health: 'degraded',
      healthLabel: 'Degraded',
      error: 'Service status unavailable.'
    };

    (component as any).syncServiceStatusVisibility();
    expect(component.serviceStatusPanelRendered).toBe(true);
    expect(component.serviceStatusPanelVisible).toBe(true);
    component.ngOnDestroy();
    discardPeriodicTasks();
  }));

  it('toggles the pinned service status panel and change log drawer', () => {
    component.toggleServiceStatusPanel();

    expect(component.serviceStatusPanelPinned).toBe(true);
    expect(component.serviceStatusPanelRendered).toBe(true);
    expect(component.serviceStatusPanelVisible).toBe(true);

    component.toggleChangeLog();

    expect(component.changeLogExpanded).toBe(true);
    expect(component.serviceStatusPanelPinned).toBe(true);

    component.toggleServiceStatusPanel();

    expect(component.serviceStatusPanelPinned).toBe(false);
    expect(component.changeLogExpanded).toBe(false);
    expect(component.serviceStatusPanelVisible).toBe(false);
  });

  it('opens the service change log directly from the admin jump action', () => {
    component.handleServiceHealthRequest('change-log');

    expect(component.serviceStatusPanelPinned).toBe(true);
    expect(component.serviceStatusPanelRendered).toBe(true);
    expect(component.serviceStatusPanelVisible).toBe(true);
    expect(component.changeLogExpanded).toBe(true);
  });

  it('still lets admins manually open service health regardless of host', () => {
    component.user = { userId: 'admin-1', userLevel: UserRoles.admin } as any;

    component.handleServiceHealthRequest('panel');

    expect(component.serviceStatusPanelPinned).toBe(true);
    expect(component.serviceStatusPanelRendered).toBe(true);
    expect(component.serviceStatusPanelVisible).toBe(true);
  });

  it('expands changelog and opens panel when printServiceHealth is invoked', () => {
    const printSpy = jest.spyOn(window, 'print').mockImplementation(() => {});
    component.changeLogExpanded = false;
    component.changeLogVersionQuery = 'test';
    component.selectedChangeLogVersion = '4.0.0';

    component.printServiceHealth();

    expect(component.changeLogExpanded).toBe(true);
    expect(component.changeLogVersionQuery).toBe('');
    expect(component.selectedChangeLogVersion).toBe('');
    expect(component.serviceStatusPanelPinned).toBe(true);
    expect(component.serviceStatusPanelVisible).toBe(true);
    printSpy.mockRestore();
  });

  it('tears down safely before subscriptions are initialized', () => {
    expect(() => component.ngOnDestroy()).not.toThrow();
  });
});
