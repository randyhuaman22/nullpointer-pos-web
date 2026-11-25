import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

function defaultGatewayUrl(): string {
  // El Gateway siempre se resuelve en el mismo equipo que sirve la web.
  // Así funciona igual desde la laptop o desde otro dispositivo conectado a la LAN,
  // sin exponer ni pedir una IP al usuario.
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const protocol = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'https' : 'http';
  return host ? `${protocol}://${host}:8080` : '';
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  readonly baseUrl = signal(defaultGatewayUrl());

  constructor(private http: HttpClient) {}

  get<T = any>(path: string, query: Record<string, string | number | boolean | undefined> = {}): Observable<T> {
    let params = new HttpParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    });
    return this.http.get<T>(this.baseUrl() + path, { params });
  }

  post<T = any>(path: string, body: any): Observable<T> {
    return this.http.post<T>(this.baseUrl() + path, body);
  }

  put<T = any>(path: string, body: any): Observable<T> {
    return this.http.put<T>(this.baseUrl() + path, body);
  }

  patch<T = any>(path: string, body: any = null): Observable<T> {
    return this.http.patch<T>(this.baseUrl() + path, body);
  }

  delete<T = any>(path: string): Observable<T> {
    return this.http.delete<T>(this.baseUrl() + path);
  }

  download(path: string, accept = '*/*'): Observable<Blob> {
    const headers = new HttpHeaders({ Accept: accept });
    return this.http.get(this.baseUrl() + path, { headers, responseType: 'blob' });
  }

  downloadPost(path: string, body: any, accept = 'application/pdf'): Observable<Blob> {
    const headers = new HttpHeaders({ Accept: accept });
    return this.http.post(this.baseUrl() + path, body, { headers, responseType: 'blob' });
  }
}
